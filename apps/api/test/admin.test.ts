import { createTestApp, type TestContext } from './app';
import { actor, approveOrg, asOrg, createOrg, makeAdmin, PDF, type Actor } from './fixtures';
import { receivedOrder } from './logistics-fixtures';

/** Console d'administration en lecture (ticket #26) : toute lecture est journalisée. */
describe('Console d’administration', () => {
  let t: TestContext;
  let admin: Actor;
  let kaseba: Actor;
  let ruth: Actor;
  let orgK: string;

  const reads = () =>
    t.prisma.auditLog.findMany({
      where: { actorUserId: admin.userId, action: { startsWith: 'admin.' } },
      select: { action: true, entityType: true, entityId: true, organizationId: true },
      orderBy: { createdAt: 'asc' },
    });

  beforeAll(async () => {
    t = await createTestApp();
  });
  beforeEach(async () => {
    await t.reset();
    admin = await makeAdmin(t, await actor(t, 'Admin'));
    kaseba = await actor(t, 'Kaseba');
    orgK = await createOrg(kaseba, 'Kaseba Import');
    const slug = await approveOrg(t, orgK);
    ruth = await actor(t, 'Ruth');
    await receivedOrder(t, kaseba, orgK, slug, ruth);
  });
  afterAll(async () => {
    await t.app.close();
  });

  it('réservée à l’administration', async () => {
    await kaseba.agent.get('/api/admin/overview').expect(403);
    await ruth.agent.get('/api/admin/orders').expect(403);
  });

  it('vue globale et listes paginées', async () => {
    const o = await admin.agent.get('/api/admin/overview').expect(200);
    expect(o.body).toMatchObject({
      users: 3,
      organizations: { approved: 1, pending: 0 },
      ordersActive: 1,
      paymentsToVerify: 0,
    });
    const users = await admin.agent.get('/api/admin/users?page=1&pageSize=2').expect(200);
    expect(users.body).toMatchObject({ total: 3, page: 1, pageSize: 2 });
    expect(users.body.items).toHaveLength(2);
    const found = await admin.agent.get('/api/admin/users?q=ruth').expect(200);
    expect(found.body.items.map((u: { email: string }) => u.email)).toEqual(['ruth@example.test']);

    const orgs = await admin.agent.get('/api/admin/organizations').expect(200);
    expect(orgs.body.items[0]).toMatchObject({ name: 'Kaseba Import', members: 1, orders: 1 });
    const orders = await admin.agent.get(`/api/admin/orders?organizationId=${orgK}`).expect(200);
    expect(orders.body.items[0]).toMatchObject({
      organizationName: 'Kaseba Import',
      finalAmount: 13568,
    });
    const payments = await admin.agent.get('/api/admin/payments').expect(200);
    expect(payments.body.total).toBe(1);
    await admin.agent.get('/api/admin/parcels').expect(200);
    await admin.agent.get('/api/admin/orders?pageSize=500').expect(400);
  });

  it('tendances sur 8 semaines, prochaine action, santé et filtres du journal', async () => {
    const o = await admin.agent.get('/api/admin/overview').expect(200);
    expect(o.body.weekly).toHaveLength(8);
    const thisWeek = o.body.weekly.at(-1);
    expect(thisWeek).toMatchObject({ signups: 3, requests: 1, orders: 1 });
    expect(o.body.queue).toEqual({
      nextVerificationOrgId: null,
      oldestVerificationHours: null,
      nextDisputeId: null,
      openReports: 0,
      nextReportId: null,
    });

    const h = await admin.agent.get('/api/admin/health').expect(200);
    expect(h.body).toMatchObject({
      environment: 'test',
      database: 'ok',
      redis: 'ok',
      emails: { transport: 'fake' },
      errorReporting: false,
    });
    expect(h.body.emails.queued).toEqual(expect.any(Number));
    expect(JSON.stringify(h.body)).not.toMatch(/HASH_SALT|FILES_ENCRYPTION|password/i);
    await kaseba.agent.get('/api/admin/health').expect(403);

    const byType = await admin.agent.get('/api/admin/audit?entityType=overview').expect(200);
    expect(
      byType.body.items.every((a: { entityType: string }) => a.entityType === 'overview'),
    ).toBe(true);
    const future = new Date(Date.now() + 86_400_000).toISOString();
    const none = await admin.agent
      .get(`/api/admin/audit?from=${encodeURIComponent(future)}`)
      .expect(200);
    expect(none.body.total).toBe(0);
  });

  it('chaque lecture est journalisée, avec l’organisation consultée', async () => {
    await admin.agent.get('/api/admin/overview').expect(200);
    await admin.agent.get(`/api/admin/orders?organizationId=${orgK}`).expect(200);
    await admin.agent.get(`/api/admin/organizations/${orgK}`).expect(200);
    await admin.agent.get('/api/admin/audit').expect(200);
    expect(await reads()).toEqual([
      { action: 'admin.read', entityType: 'overview', entityId: null, organizationId: null },
      { action: 'admin.read', entityType: 'orders', entityId: null, organizationId: orgK },
      { action: 'admin.read', entityType: 'organization', entityId: orgK, organizationId: orgK },
      { action: 'admin.read', entityType: 'audit_logs', entityId: null, organizationId: null },
    ]);
  });

  it('dossier de vérification : pièces consultables, chaque ouverture journalisée', async () => {
    for (const kind of ['rccm', 'identity'])
      await kaseba.agent
        .postFile('/api/org/verification/documents', { kind }, PDF, `${kind}.pdf`)
        .set(...asOrg(orgK))
        .expect(201);
    await kaseba.agent
      .post('/api/org/verification/submit')
      .set(...asOrg(orgK))
      .expect(201);
    const pending = await admin.agent.get('/api/admin/organizations?status=to_review').expect(200);
    expect(pending.body.items.map((o: { id: string }) => o.id)).toEqual([orgK]);
    const detail = await admin.agent.get(`/api/admin/organizations/${orgK}`).expect(200);
    expect(detail.body.verification.status).toBe('submitted');
    expect(detail.body.owners).toEqual([{ displayName: 'Kaseba', email: 'kaseba@example.test' }]);
    const doc = detail.body.verification.documents[0];
    const file = await admin.agent.get(`/api/admin/verification-documents/${doc.id}`).expect(200);
    expect(file.headers['content-type']).toBe('application/pdf');
    const opened = (await reads()).filter((r) => r.action === 'admin.document_opened');
    expect(opened).toEqual([
      {
        action: 'admin.document_opened',
        entityType: 'verification_document',
        entityId: doc.id,
        organizationId: orgK,
      },
    ]);
  });
});
