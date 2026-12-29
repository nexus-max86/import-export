import { PrismaClient } from '@konzia/db';
import { createTestApp, type TestContext } from './app';
import { actor, addMember, approveOrg, asOrg, createOrg, type Actor } from './fixtures';
import { managedReceivedOrder, receivedOrder } from './logistics-fixtures';

/** Lien de suivi sans compte (retour terrain R1, audit P1-5). */
describe('Lien de suivi sans compte', () => {
  let t: TestContext;
  let appRole: PrismaClient;
  let kaseba: Actor;
  let orgK: string;
  let patrick: { customerId: string; orderId: string; itemId: string };
  let ruthOrder: { id: string; robe: string };

  const asK = <T extends { set: (k: string, v: string) => T }>(req: T) => req.set(...asOrg(orgK));
  const linkPath = () => `/api/org/orders/${patrick.orderId}/tracking-link`;
  const createLink = async (who: Actor = kaseba) =>
    (await asK(who.agent.post(linkPath())).expect(201)).body as {
      url: string;
      createdAt: string;
      lastViewedAt: string | null;
    };
  const tokenOf = (url: string) => new URL(url).pathname.split('/').pop()!;
  const publicView = (token: string) => t.agent().get(`/api/track/${token}`);

  beforeAll(async () => {
    t = await createTestApp();
    appRole = new PrismaClient({ datasourceUrl: process.env.APP_DATABASE_URL });
  });
  beforeEach(async () => {
    await t.reset();
    kaseba = await actor(t, 'Kaseba');
    orgK = await createOrg(kaseba, 'Kaseba Import');
    const slugK = await approveOrg(t, orgK);
    await t.prisma.organization.update({
      where: { id: orgK },
      data: { phoneWhatsapp: '+243990000001' },
    });
    const ruth = await actor(t, 'Ruth');
    ruthOrder = await receivedOrder(t, kaseba, orgK, slugK, ruth);
    patrick = await managedReceivedOrder(kaseba, orgK, 'Patrick Mbuyi', '0812345678');

    // Colis partagé : la robe de Ruth et les chaussures de Patrick, avec une note interne.
    const p = await asK(kaseba.agent.post('/api/org/parcels', {})).expect(201);
    await asK(
      kaseba.agent.post(`/api/org/parcels/${p.body.id}/items`, {
        items: [
          { orderItemId: ruthOrder.robe, quantity: 2 },
          { orderItemId: patrick.itemId, quantity: 3 },
        ],
      }),
    ).expect(201);
    const event = (body: object) =>
      asK(kaseba.agent.post(`/api/org/parcels/${p.body.id}/events`, body)).expect(201);
    await event({ kind: 'step', stepCode: 'received_origin_warehouse', location: 'Guangzhou' });
    await event({ kind: 'step', stepCode: 'checked', note: 'Note interne secrète' });
    await event({ kind: 'anomaly', anomalyType: 'damaged', note: 'Carton abîmé, client Patrick' });
  });
  afterAll(async () => {
    await appRole.$disconnect();
    await t.app.close();
  });

  it('sans connexion, le lien ne montre que les articles et étapes visibles du client', async () => {
    expect((await asK(kaseba.agent.get(linkPath())).expect(200)).body).toEqual({ link: null });
    const link = await createLink();
    expect(link.url).toMatch(/^http:\/\/localhost:\d+\/suivi\/[A-Za-z0-9_-]{32}$/);
    expect(link.lastViewedAt).toBeNull();

    const res = await publicView(tokenOf(link.url)).expect(200);
    expect(res.body).toMatchObject({
      orderNumber: expect.stringMatching(/^KZ-\d{4}-\d{6}$/),
      status: 'in_logistics',
      organizationName: 'Kaseba Import',
      organizationWhatsapp: '+243990000001',
      handoverConfirmedAt: null,
      items: [{ description: 'Chaussures de sécurité', quantity: 3 }],
    });
    expect(res.body.statusHistory.map((h: { status: string }) => h.status)).toEqual(
      expect.arrayContaining(['paid', 'in_logistics']),
    );
    expect(res.body.parcels).toHaveLength(1);
    expect(res.body.parcels[0]).toMatchObject({
      parcelCode: expect.stringMatching(/^KZ-P-/),
      currentLabel: 'Reçu à l’entrepôt d’origine',
      items: [{ description: 'Chaussures de sécurité', quantity: 3 }],
    });
    expect(res.body.parcels[0].events.map((e: { label: string }) => e.label)).toEqual([
      'Reçu à l’entrepôt d’origine',
      'Anomalie : Endommagé',
    ]);
    // Ni montant, ni note interne, ni autre client, ni coordonnées du client.
    const raw = JSON.stringify(res.body);
    expect(raw).not.toMatch(/amount|USD|7500|2500|secrète|Carton|Robe|Ruth|Patrick|0812345678/i);

    // La première ouverture est notée pour le commissionnaire ; l'action est tracée.
    const after = await asK(kaseba.agent.get(linkPath())).expect(200);
    expect(after.body.link.lastViewedAt).toEqual(expect.any(String));
    const order = await asK(kaseba.agent.get(`/api/org/orders/${patrick.orderId}`)).expect(200);
    expect(order.body.events.map((e: { type: string }) => e.type)).toContain(
      'tracking_link_created',
    );
    expect(
      await t.prisma.auditLog.count({
        where: { action: 'order.tracking_link_created', entityId: patrick.orderId },
      }),
    ).toBe(1);
  });

  it('un nouveau lien remplace l’ancien ; un lien désactivé cesse de fonctionner', async () => {
    const first = tokenOf((await createLink()).url);
    const second = tokenOf((await createLink()).url);
    expect(second).not.toBe(first);
    await publicView(first).expect(404);
    await publicView(second).expect(200);

    await asK(kaseba.agent.delete(linkPath())).expect(204);
    const gone = await publicView(second).expect(404);
    expect(gone.body.message).toBe('Ce lien de suivi n’est plus actif.');
    expect((await asK(kaseba.agent.get(linkPath())).expect(200)).body).toEqual({ link: null });
    await asK(kaseba.agent.delete(linkPath())).expect(404);

    const types = (
      await asK(kaseba.agent.get(`/api/org/orders/${patrick.orderId}`)).expect(200)
    ).body.events.map((e: { type: string }) => e.type);
    expect(types).toEqual(
      expect.arrayContaining([
        'tracking_link_created',
        'tracking_link_renewed',
        'tracking_link_revoked',
      ]),
    );
  });

  it('la comptabilité et les livreurs voient le lien sans le gérer ; un autre commissionnaire rien', async () => {
    const compta = await actor(t, 'Compta');
    await addMember(t, orgK, compta.userId, 'accountant');
    const livreur = await actor(t, 'Livreur');
    await addMember(t, orgK, livreur.userId, 'courier');
    const vendeuse = await actor(t, 'Vendeuse');
    await addMember(t, orgK, vendeuse.userId, 'sales');

    await asK(compta.agent.post(linkPath())).expect(403);
    await asK(livreur.agent.post(linkPath())).expect(403);
    const link = await createLink(vendeuse);
    expect((await asK(compta.agent.get(linkPath())).expect(200)).body.link.url).toBe(link.url);
    await asK(livreur.agent.delete(linkPath())).expect(403);

    const autre = await actor(t, 'Mwamba');
    const orgM = await createOrg(autre, 'Mwamba Express');
    await autre.agent
      .post(linkPath())
      .set(...asOrg(orgM))
      .expect(404);
    await autre.agent
      .get(linkPath())
      .set(...asOrg(orgM))
      .expect(404);
  });

  it('commande annulée, ou terminée depuis plus de 30 jours : lien inactif', async () => {
    // Commande terminée il y a 29 jours, puis une autre il y a 31 jours (historique en insertion seule).
    const complete = async (orderId: string, daysAgo: number) => {
      await t.prisma
        .$executeRaw`UPDATE orders SET status = 'completed' WHERE id = ${orderId}::uuid`;
      await t.prisma.orderEvent.create({
        data: {
          orderId,
          organizationId: orgK,
          type: 'status_changed',
          fromStatus: 'ready_for_handover',
          toStatus: 'completed',
          actorUserId: kaseba.userId,
          at: new Date(Date.now() - daysAgo * 86_400_000),
        },
      });
    };
    const token = tokenOf((await createLink()).url);
    await complete(patrick.orderId, 29);
    await publicView(token).expect(200);
    const ruthLink = await asK(
      kaseba.agent.post(`/api/org/orders/${ruthOrder.id}/tracking-link`),
    ).expect(201);
    await complete(ruthOrder.id, 31);
    await publicView(tokenOf(ruthLink.body.url)).expect(404);

    await t.prisma
      .$executeRaw`UPDATE orders SET status = 'cancelled', cancelled_reason = 'Client injoignable' WHERE id = ${patrick.orderId}::uuid`;
    await publicView(token).expect(404);
    await asK(kaseba.agent.post(linkPath())).expect(409);
  });

  it('jeton inconnu ou mal formé : 404 ; la table reste invisible sans utilisateur', async () => {
    await createLink();
    await publicView('abc').expect(404);
    await publicView('A'.repeat(32)).expect(404);
    await publicView(`${'A'.repeat(31)}'`).expect(404);

    const anonymous = await appRole.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.user_id', '', true)`;
      return tx.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM order_tracking_links`;
    });
    expect(Number(anonymous[0]!.n)).toBe(0);
  });
});
