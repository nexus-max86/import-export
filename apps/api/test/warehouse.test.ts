import { PrismaClient } from '@konzia/db';
import { randomUUID } from 'node:crypto';
import { createTestApp, type TestContext } from './app';
import { actor, addMember, approveOrg, asOrg, createOrg, type Actor } from './fixtures';
import { sendQuote, sendRequest } from './quote-fixtures';

/** Entrepôts, contrôles à la réception et stock (R-3). */
describe('Entrepôt et stock', () => {
  let t: TestContext;
  let appRole: PrismaClient;
  let kaseba: Actor;
  let logistique: Actor;
  let vendeuse: Actor;
  let orgK: string;
  let slugK: string;
  let order: { id: string; robe: string; ecouteurs: string; so: string };

  const asK = <T extends { set: (k: string, v: string) => T }>(req: T) => req.set(...asOrg(orgK));

  /** Commande acceptée, payée et achetée en totalité (robe × 2, écouteurs × 5). */
  async function boughtOrder(customer: Actor) {
    const lub = await t.prisma.city.findUniqueOrThrow({ where: { name: 'Lubumbashi' } });
    await customer.agent
      .put('/api/me/profile', { displayName: 'Ruth Kabeya', cityId: lub.id })
      .expect(200);
    const r = await sendRequest(customer, [slugK]);
    const q = await sendQuote(t, kaseba, orgK, r);
    const id = (
      await customer.agent
        .post(`/api/quotes/${q.quoteId}/accept`, { versionId: q.versionId })
        .expect(201)
    ).body.orderId as string;
    await asK(
      kaseba.agent.post(`/api/org/orders/${id}/payments`, {
        method: 'cash',
        amount: 13568,
        currency: 'USD',
        idempotencyKey: randomUUID(),
      }),
    ).expect(201);
    const detail = await asK(kaseba.agent.get(`/api/org/orders/${id}`)).expect(200);
    const [robe, ecouteurs] = detail.body.items.map((i: { id: string }) => i.id);
    const so = await asK(
      kaseba.agent.post('/api/org/supplier-orders', {
        storeName: 'SHEIN',
        purchasedAt: new Date().toISOString(),
        amount: 9000,
        currency: 'USD',
        items: [
          { orderItemId: robe, quantity: 2 },
          { orderItemId: ecouteurs, quantity: 5 },
        ],
      }),
    ).expect(201);
    return { id, robe, ecouteurs, so: so.body.id as string };
  }

  const newWarehouse = async (name = 'Entrepôt Guangzhou') =>
    (
      await asK(logistique.agent.post('/api/org/warehouses', { name, city: 'Guangzhou' })).expect(
        201,
      )
    ).body as { id: string };
  const stock = (qs = '') => asK(vendeuse.agent.get(`/api/org/stock?${qs}`)).expect(200);

  beforeAll(async () => {
    t = await createTestApp();
    appRole = new PrismaClient({ datasourceUrl: process.env.APP_DATABASE_URL });
  });
  beforeEach(async () => {
    await t.reset();
    kaseba = await actor(t, 'Kaseba');
    orgK = await createOrg(kaseba, 'Kaseba Import');
    slugK = await approveOrg(t, orgK);
    logistique = await actor(t, 'Logistique');
    await addMember(t, orgK, logistique.userId, 'logistics');
    vendeuse = await actor(t, 'Vendeuse');
    await addMember(t, orgK, vendeuse.userId, 'sales');
    order = await boughtOrder(await actor(t, 'Ruth'));
  });
  afterAll(async () => {
    await appRole.$disconnect();
    await t.app.close();
  });

  it('entrepôts : la logistique les crée et les désactive ; nom unique ; ni vendeuse ni autre organisation', async () => {
    const w = await newWarehouse();
    await asK(
      logistique.agent.post('/api/org/warehouses', { name: ' entrepôt guangzhou ' }),
    ).expect(409);
    await asK(vendeuse.agent.post('/api/org/warehouses', { name: 'Autre' })).expect(403);
    const list = await asK(vendeuse.agent.get('/api/org/warehouses')).expect(200);
    expect(list.body).toMatchObject([{ id: w.id, name: 'Entrepôt Guangzhou', isActive: true }]);
    const off = await asK(
      logistique.agent.patch(`/api/org/warehouses/${w.id}`, { isActive: false }),
    ).expect(200);
    expect(off.body.isActive).toBe(false);

    const other = await actor(t, 'Autre');
    const orgO = await createOrg(other, 'Autre Import');
    expect((await other.agent.get('/api/org/warehouses').set(...asOrg(orgO))).body).toEqual([]);
    await other.agent
      .patch(`/api/org/warehouses/${w.id}`, { isActive: true })
      .set(...asOrg(orgO))
      .expect(404);
  });

  it('réception avec entrepôt : les unités reçues sont contrôlées, avec état et emplacement', async () => {
    const w = await newWarehouse();
    await asK(
      kaseba.agent.post(`/api/org/supplier-orders/${order.so}/receive`, {
        warehouseId: w.id,
        items: [
          { orderItemId: order.robe, qtyReceived: 2, condition: 'ok', location: 'A-01' },
          {
            orderItemId: order.ecouteurs,
            qtyReceived: 1,
            condition: 'damaged',
            note: 'Boîte écrasée',
          },
        ],
      }),
    ).expect(201);
    const all = await stock('tab=all');
    expect(all.body.counts).toEqual({
      to_control: 0,
      available: 2,
      damaged: 1,
      packed: 0,
      all: 2,
    });
    const robe = all.body.items.find((r: { id: string }) => r.id === order.robe);
    expect(robe).toMatchObject({
      received: 2,
      controlled: 2,
      damaged: 0,
      available: 2,
      warehouseName: 'Entrepôt Guangzhou',
      location: 'A-01',
      customerName: 'Ruth Kabeya',
    });
    const journal = await asK(vendeuse.agent.get('/api/org/item-receipts')).expect(200);
    expect(journal.body.total).toBe(2);
    expect(journal.body.items[0]).toMatchObject({ warehouseName: 'Entrepôt Guangzhou' });

    // Un problème sans explication est refusé, même à la réception.
    await asK(
      kaseba.agent.post(`/api/org/supplier-orders/${order.so}/receive`, {
        warehouseId: w.id,
        items: [{ orderItemId: order.ecouteurs, qtyReceived: 3, condition: 'incomplete' }],
      }),
    ).expect(400);
  });

  it('contrôle après coup : jamais plus que reçu, motif exigé, entrepôt actif', async () => {
    const w = await newWarehouse();
    await asK(
      kaseba.agent.post(`/api/org/supplier-orders/${order.so}/receive`, {
        items: [{ orderItemId: order.robe, qtyReceived: 2 }],
      }),
    ).expect(201);
    expect((await stock()).body.items.map((r: { id: string }) => r.id)).toEqual([order.robe]);

    const control = (items: object[], warehouseId = w.id) =>
      asK(logistique.agent.post('/api/org/item-receipts', { warehouseId, items }));
    await control([{ orderItemId: order.robe, quantity: 1, condition: 'damaged' }]).expect(400);
    await control([{ orderItemId: order.robe, quantity: 3, condition: 'ok' }]).expect(400);
    await control([
      { orderItemId: order.robe, quantity: 1, condition: 'damaged', note: 'Couture déchirée' },
    ]).expect(201);
    await control([{ orderItemId: order.robe, quantity: 2, condition: 'ok' }]).expect(400);
    await asK(
      vendeuse.agent.post('/api/org/item-receipts', {
        warehouseId: w.id,
        items: [{ orderItemId: order.robe, quantity: 1, condition: 'ok' }],
      }),
    ).expect(403);

    const after = await stock();
    expect(after.body.counts).toMatchObject({ to_control: 1, damaged: 1 });
    expect(after.body.items[0]).toMatchObject({ controlled: 1, damaged: 1 });

    await asK(logistique.agent.patch(`/api/org/warehouses/${w.id}`, { isActive: false })).expect(
      200,
    );
    await control([{ orderItemId: order.robe, quantity: 1, condition: 'ok' }]).expect(400);
  });

  it('un article entièrement en colis passe dans « En colis »', async () => {
    await asK(
      kaseba.agent.post(`/api/org/supplier-orders/${order.so}/receive`, {
        items: [{ orderItemId: order.robe, qtyReceived: 2 }],
      }),
    ).expect(201);
    const parcel = (await asK(logistique.agent.post('/api/org/parcels', {})).expect(201)).body;
    await asK(
      logistique.agent.post(`/api/org/parcels/${parcel.id}/items`, {
        items: [{ orderItemId: order.robe, quantity: 2 }],
      }),
    ).expect(201);
    const s = await stock('tab=packed');
    expect(s.body.items).toMatchObject([{ id: order.robe, packed: 2, available: 0 }]);
    expect(s.body.counts.available).toBe(0);
  });

  it('les contrôles ne se modifient ni ne se suppriment, même en SQL avec le rôle applicatif', async () => {
    const w = await newWarehouse();
    await asK(
      kaseba.agent.post(`/api/org/supplier-orders/${order.so}/receive`, {
        warehouseId: w.id,
        items: [{ orderItemId: order.robe, qtyReceived: 2, condition: 'ok' }],
      }),
    ).expect(201);
    const asUser = <T>(userId: string, fn: (tx: Prisma) => Promise<T>) =>
      appRole.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.user_id', ${userId}, true)`;
        return fn(tx as unknown as Prisma);
      });
    type Prisma = Pick<PrismaClient, '$executeRaw'>;
    await expect(
      asUser(kaseba.userId, (tx) => tx.$executeRaw`UPDATE item_receipts SET quantity = 1`),
    ).rejects.toThrow();
    await expect(
      asUser(kaseba.userId, (tx) => tx.$executeRaw`DELETE FROM item_receipts`),
    ).rejects.toThrow();
    await expect(t.prisma.$executeRaw`DELETE FROM warehouses`).rejects.toThrow(/suppression/);
  });
});
