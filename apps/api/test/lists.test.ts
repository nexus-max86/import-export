import { createTestApp, type TestContext } from './app';
import { actor, addMember, approveOrg, asOrg, createOrg, type Actor } from './fixtures';
import { receivedOrder } from './logistics-fixtures';

/** Listes paginées côté serveur des achats et des expéditions (R-9). */
describe('Achats et expéditions paginés', () => {
  let t: TestContext;
  let kaseba: Actor;
  let orgK: string;
  let slugK: string;

  const asK = <T extends { set: (k: string, v: string) => T }>(req: T) => req.set(...asOrg(orgK));

  beforeAll(async () => {
    t = await createTestApp();
  });
  beforeEach(async () => {
    await t.reset();
    kaseba = await actor(t, 'Kaseba');
    orgK = await createOrg(kaseba, 'Kaseba Import');
    slugK = await approveOrg(t, orgK);
    await receivedOrder(t, kaseba, orgK, slugK, await actor(t, 'Ruth'));
  });
  afterAll(async () => {
    await t.app.close();
  });

  it('achats : onglets, compteurs, recherche par commande ou article, tri, taille de page', async () => {
    const page = (qs: string) =>
      asK(kaseba.agent.get(`/api/org/supplier-orders/page?${qs}`)).expect(200);
    const received = await page('tab=received');
    expect(received.body.counts).toMatchObject({ progress: 0, received: 1, all: 1 });
    expect(received.body.items[0]).toMatchObject({ storeName: 'SHEIN', status: 'received' });
    const number = received.body.items[0].items[0].orderNumber as string;
    expect((await page(`tab=all&q=${number}`)).body.total).toBe(1);
    expect((await page('tab=all&q=robe')).body.total).toBe(1);
    expect((await page('tab=all&q=introuvable')).body.counts.all).toBe(0);
    expect((await page('tab=progress')).body.items).toEqual([]);
    await asK(kaseba.agent.get('/api/org/supplier-orders/page?pageSize=7')).expect(400);
    // La logistique ne voit pas les achats (coûts réels).
    const logistique = await actor(t, 'Logistique');
    await addMember(t, orgK, logistique.userId, 'logistics');
    await logistique.agent
      .get('/api/org/supplier-orders/page')
      .set(...asOrg(orgK))
      .expect(403);
  });

  it('expéditions : onglets par statut, recherche par ville, plus récentes d’abord', async () => {
    for (const destination of ['Lubumbashi', 'Kolwezi'])
      await asK(
        kaseba.agent.post('/api/org/shipments', { mode: 'air', origin: 'Guangzhou', destination }),
      ).expect(201);
    const page = (qs: string) => asK(kaseba.agent.get(`/api/org/shipments/page?${qs}`)).expect(200);
    const all = await page('');
    expect(all.body.counts).toEqual({
      planned: 2,
      in_transit: 0,
      arrived: 0,
      cancelled: 0,
      all: 2,
    });
    expect(all.body.items.map((s: { destination: string }) => s.destination)).toEqual([
      'Kolwezi',
      'Lubumbashi',
    ]);
    expect((await page('dir=asc')).body.items[0].destination).toBe('Lubumbashi');
    expect((await page('q=kolw')).body.total).toBe(1);
    expect((await page('tab=in_transit')).body.items).toEqual([]);
    const other = await actor(t, 'Autre');
    const orgO = await createOrg(other, 'Autre Import');
    const theirs = await other.agent
      .get('/api/org/shipments/page')
      .set(...asOrg(orgO))
      .expect(200);
    expect(theirs.body.counts.all).toBe(0);
  });

  it('devis : onglets par statut, recherche par client, réservés aux rôles qui font les devis', async () => {
    const page = (qs: string) => asK(kaseba.agent.get(`/api/org/quotes/page?${qs}`)).expect(200);
    const accepted = await page('tab=accepted');
    expect(accepted.body.counts).toMatchObject({ draft: 0, sent: 0, accepted: 1, all: 1 });
    expect(accepted.body.items[0]).toMatchObject({
      status: 'accepted',
      versionNo: 1,
      currency: 'USD',
      totalAmount: 13568,
    });
    expect((await page('tab=all&q=ruth')).body.total).toBe(1);
    expect((await page('tab=all&q=personne')).body.total).toBe(0);
    const logistique = await actor(t, 'Logistique');
    await addMember(t, orgK, logistique.userId, 'logistics');
    await logistique.agent
      .get('/api/org/quotes/page')
      .set(...asOrg(orgK))
      .expect(403);
  });
});
