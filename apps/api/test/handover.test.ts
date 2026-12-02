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
    };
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
    expect(org.body.handover).toEqual({ code: null, verifiedAt: null });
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
    expect(await myCode()).toEqual({ code: null, verifiedAt: expect.any(String) });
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
});
