import { PrismaClient } from '@konzia/db';
import { createTestApp, type TestContext } from './app';
import { actor, addMember, approveOrg, asOrg, createOrg, type Actor } from './fixtures';
import { receivedOrder } from './logistics-fixtures';

/** Code de remise à 4 chiffres (D-2) : vu du client seul, vérifié par la base à la remise. */
describe('Code de remise', () => {
  let t: TestContext;
  let appRole: PrismaClient;
  let kaseba: Actor;
  let livreur: Actor; // rôle logistique (la fixture n'ajoute pas de livreur)
  let ruth: Actor;
  let orgK: string;
  let slugK: string;
  let orderId: string;

  const asK = <T extends { set: (k: string, v: string) => T }>(req: T) => req.set(...asOrg(orgK));
  const hand = (who: Actor, code: string) =>
    asK(who.agent.post(`/api/org/orders/${orderId}/handover`, { code }));
  const myCode = async () =>
    (await ruth.agent.get(`/api/orders/${orderId}`).expect(200)).body.handover as {
      code: string | null;
      verifiedAt: string | null;
      confirmedBy: 'code' | 'customer' | null;
    };
  const move = (status: string) =>
    asK(kaseba.agent.post(`/api/org/orders/${orderId}/status`, { status })).expect(201);
  const toHandover = async () => {
    for (const s of ['in_logistics', 'in_transit', 'at_distribution_point', 'ready_for_handover'])
      await move(s);
  };
  const confirm = (who: Actor) => who.agent.post(`/api/orders/${orderId}/confirm-receipt`);
  const tasks = (who: Actor) => asK(who.agent.get('/api/org/handovers'));
  const asUser = <T>(userId: string, fn: (tx: Pick<PrismaClient, '$queryRaw'>) => Promise<T>) =>
    appRole.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.user_id', ${userId}, true)`;
      return fn(tx);
    });

  beforeAll(async () => {
    t = await createTestApp();
    appRole = new PrismaClient({ datasourceUrl: process.env.APP_DATABASE_URL });
  });
  beforeEach(async () => {
    await t.reset();
    kaseba = await actor(t, 'Kaseba');
    orgK = await createOrg(kaseba, 'Kaseba Import');
    slugK = await approveOrg(t, orgK);
    livreur = await actor(t, 'Logistique');
    await addMember(t, orgK, livreur.userId, 'logistics');
    ruth = await actor(t, 'Ruth');
    orderId = (await receivedOrder(t, kaseba, orgK, slugK, ruth)).id;
  });
  afterAll(async () => {
    await appRole.$disconnect();
    await t.app.close();
  });

  it('le client voit son code ; le commissionnaire jamais, même en SQL', async () => {
    const h = await myCode();
    expect(h.code).toMatch(/^\d{4}$/);
    expect(h.verifiedAt).toBeNull();
    const org = await asK(kaseba.agent.get(`/api/org/orders/${orderId}`)).expect(200);
    expect(org.body.handover).toEqual({ code: null, verifiedAt: null, confirmedBy: null });
    expect(JSON.stringify(org.body)).not.toContain(`"${h.code}"`);

    const seenByOrg = await asUser(
      kaseba.userId,
      (tx) => tx.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM order_handover_codes`,
    );
    expect(Number(seenByOrg[0]!.n)).toBe(0);
    const seenByRuth = await asUser(
      ruth.userId,
      (tx) => tx.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM order_handover_codes`,
    );
    expect(Number(seenByRuth[0]!.n)).toBe(1);
  });

  it('la logistique saisit le bon code : remise confirmée, journalisée, une seule fois', async () => {
    const { code } = await myCode();
    const res = await hand(livreur, code!).expect(201);
    expect(res.body.handover.verifiedAt).toEqual(expect.any(String));
    expect(res.body.events.at(-1)).toMatchObject({
      type: 'handover_confirmed',
      note: 'Code de remise vérifié',
    });
    expect(await myCode()).toEqual({
      code: null,
      verifiedAt: expect.any(String),
      confirmedBy: 'code',
    });
    await hand(livreur, code!).expect(409);
    const audit = await t.prisma.auditLog.findFirst({
      where: { action: 'order.handover_confirmed', entityId: orderId },
    });
    expect(audit?.actorUserId).toBe(livreur.userId);
  });

  it('5 erreurs bloquent 15 minutes, même avec le bon code ; les essais ratés sont comptés', async () => {
    const { code } = await myCode();
    const wrong = code === '0000' ? '1111' : '0000';
    for (let i = 0; i < 4; i++) await hand(kaseba, wrong).expect(400);
    await hand(kaseba, wrong).expect(429);
    await hand(kaseba, code!).expect(429);
    await t.prisma.orderHandoverCode.update({
      where: { orderId },
      data: { lockedUntil: new Date(Date.now() - 1000) },
    });
    await hand(kaseba, code!).expect(201);
  });

  it('au-delà de 15 erreurs cumulées, la vérification est bloquée même avec le bon code', async () => {
    const { code } = await myCode();
    const wrong = code === '0000' ? '1111' : '0000';
    for (let round = 0; round < 3; round++) {
      for (let i = 0; i < 5; i++) await hand(kaseba, wrong);
      await t.prisma.orderHandoverCode.update({
        where: { orderId },
        data: { lockedUntil: new Date(Date.now() - 1000) },
      });
    }
    const res = await hand(kaseba, code!).expect(423);
    expect(res.body.message).toMatch(/Contactez l’équipe Konzia/);
    expect((await myCode()).verifiedAt).toBeNull();
  });

  it('ni vendeuse ni autre organisation ; format vérifié', async () => {
    const { code } = await myCode();
    const vendeuse = await actor(t, 'Vendeuse');
    await addMember(t, orgK, vendeuse.userId, 'sales');
    await hand(vendeuse, code!).expect(403);
    await hand(kaseba, '12a4').expect(400);
    const other = await actor(t, 'Autre');
    const orgO = await createOrg(other, 'Autre Import');
    await other.agent
      .post(`/api/org/orders/${orderId}/handover`, { code })
      .set(...asOrg(orgO))
      .expect(404);
    expect((await myCode()).verifiedAt).toBeNull();
  });

  it('le client confirme lui-même la réception, une fois ses articles arrivés', async () => {
    const early = await confirm(ruth).expect(409);
    expect(early.body.message).toMatch(/pas encore arrivés/);
    await toHandover();
    const other = await actor(t, 'Moise');
    await confirm(other).expect(404);
    await confirm(kaseba).expect(404); // le commissionnaire n'est pas le client
    const res = await confirm(ruth).expect(201);
    expect(res.body.handover).toEqual({
      code: null,
      verifiedAt: expect.any(String),
      confirmedBy: 'customer',
    });
    expect(res.body.events.at(-1)).toMatchObject({
      type: 'handover_confirmed',
      note: 'Réception confirmée par le client',
    });
    await confirm(ruth).expect(409);
    // Le code ne sert plus : la remise est déjà confirmée.
    const h = await t.prisma.orderHandoverCode.findUniqueOrThrow({ where: { orderId } });
    await hand(livreur, h.code).expect(409);

    const org = await asK(kaseba.agent.get(`/api/org/orders/${orderId}`)).expect(200);
    expect(org.body.handover).toMatchObject({ confirmedBy: 'customer' });
    const audit = await t.prisma.auditLog.findFirst({
      where: { action: 'order.receipt_confirmed', entityId: orderId },
    });
    expect(audit).toMatchObject({ actorUserId: ruth.userId, actorRole: 'customer' });
    // L'équipe est prévenue (propriétaire, commercial, logistique), pas le client.
    const notes = await t.prisma.notification.findMany({ where: { type: 'receipt_confirmed' } });
    expect(notes.map((n) => n.recipientUserId).sort()).toEqual(
      [kaseba.userId, livreur.userId].sort(),
    );
    expect(notes[0]!.link).toBe(`/pro/commandes/${orderId}`);
  });

  it('écran des remises : livreur et logistique, sans montant ni code ; refusé aux autres rôles', async () => {
    const courier = await actor(t, 'Livreur');
    await addMember(t, orgK, courier.userId, 'courier');
    expect((await tasks(courier).expect(200)).body).toEqual([]);
    await toHandover();
    const list = (await tasks(courier).expect(200)).body as Record<string, unknown>[];
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      orderId,
      status: 'ready_for_handover',
      customerName: expect.any(String),
      hasCode: true,
      confirmedAt: null,
      confirmedBy: null,
      items: [
        { description: expect.any(String), quantity: 2 },
        { description: expect.any(String), quantity: 5 },
      ],
    });
    const { code } = await myCode();
    const raw = JSON.stringify(list);
    expect(raw).not.toMatch(/amount|Amount|13568/);
    expect(raw).not.toContain(`"${code}"`);

    // Le livreur confirme la remise avec le code : la commande passe en fin de liste.
    await hand(courier, code!).expect(201);
    const after = (await tasks(livreur).expect(200)).body as Record<string, unknown>[];
    expect(after[0]).toMatchObject({ confirmedAt: expect.any(String), confirmedBy: 'code' });

    const compta = await actor(t, 'Comptable');
    await addMember(t, orgK, compta.userId, 'accountant');
    await tasks(compta).expect(403);
    const vendeuse = await actor(t, 'Vendeuse');
    await addMember(t, orgK, vendeuse.userId, 'sales');
    await tasks(vendeuse).expect(403);
  });
});
