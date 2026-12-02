import { createTestApp, type TestContext } from './app';
import { actor, addMember, approveOrg, asOrg, createOrg, makeAdmin, type Actor } from './fixtures';
import { receivedOrder } from './logistics-fixtures';

/** Avis (P1-4) et signalements (R-11), avec modération par l'administration. */
describe('Avis et signalements', () => {
  let t: TestContext;
  let kaseba: Actor;
  let ruth: Actor;
  let orgK: string;
  let slugK: string;
  let orderId: string;

  const complete = (id: string) =>
    t.prisma.$executeRaw`UPDATE orders SET status = 'completed' WHERE id = ${id}::uuid`;
  const review = (body: object = { rating: 4, comment: 'Rapide et honnête.' }) =>
    ruth.agent.post(`/api/orders/${orderId}/review`, body);
  const publicReviews = async () =>
    (await t.agent().get(`/api/commissioners/${slugK}/reviews`).expect(200)).body;

  beforeAll(async () => {
    t = await createTestApp();
  });
  beforeEach(async () => {
    await t.reset();
    kaseba = await actor(t, 'Kaseba');
    orgK = await createOrg(kaseba, 'Kaseba Import');
    slugK = await approveOrg(t, orgK);
    ruth = await actor(t, 'Ruth');
    orderId = (await receivedOrder(t, kaseba, orgK, slugK, ruth)).id;
    // Après le fixture, qui fixe lui-même le nom d'affichage.
    await t.prisma.user.update({
      where: { id: ruth.userId },
      data: { displayName: 'Ruth Kabeya' },
    });
  });
  afterAll(async () => {
    await t.app.close();
  });

  it('un avis par commande terminée, publié avec un nom abrégé ; moyenne sur le profil', async () => {
    await review().expect(409);
    await complete(orderId);
    await review({ rating: 6 }).expect(400);
    const r = await review().expect(201);
    expect(r.body).toMatchObject({ authorName: 'Ruth K.', rating: 4, status: 'published' });
    await review().expect(409);
    expect(await publicReviews()).toMatchObject([{ authorName: 'Ruth K.', rating: 4 }]);
    const profile = await t.agent().get(`/api/commissioners/${slugK}`).expect(200);
    expect(profile.body.reviews).toEqual({ average: 4, count: 1 });
    const order = await ruth.agent.get(`/api/orders/${orderId}`).expect(200);
    expect(order.body.review).toMatchObject({ rating: 4 });

    // Un autre client ne peut pas donner d'avis sur cette commande.
    const autre = await actor(t, 'Autre');
    await autre.agent.post(`/api/orders/${orderId}/review`, { rating: 1 }).expect(404);
  });

  it('le commissionnaire répond une fois ; la logistique ne répond pas', async () => {
    await complete(orderId);
    const r = (await review().expect(201)).body;
    const logistique = await actor(t, 'Logistique');
    await addMember(t, orgK, logistique.userId, 'logistics');
    await logistique.agent
      .post(`/api/org/reviews/${r.id}/reply`, { reply: 'Merci !' })
      .set(...asOrg(orgK))
      .expect(403);
    await kaseba.agent
      .post(`/api/org/reviews/${r.id}/reply`, { reply: 'Merci pour votre confiance.' })
      .set(...asOrg(orgK))
      .expect(201);
    await kaseba.agent
      .post(`/api/org/reviews/${r.id}/reply`, { reply: 'Encore merci.' })
      .set(...asOrg(orgK))
      .expect(409);
    const mine = await kaseba.agent
      .get('/api/org/reviews')
      .set(...asOrg(orgK))
      .expect(200);
    expect(mine.body[0]).toMatchObject({ reply: 'Merci pour votre confiance.' });
    expect(mine.body[0].orderNumber).toMatch(/^KZ-/);
    // La base refuse aussi de modifier la note après coup.
    await expect(
      t.prisma.$executeRaw`UPDATE reviews SET rating = 5 WHERE id = ${r.id}::uuid`,
    ).rejects.toThrow(/ne se modifie pas/);
  });

  it('signalement d’un avis puis masquage par l’administration, motivé et journalisé', async () => {
    await complete(orderId);
    const r = (await review({ rating: 1, comment: 'Arnaque totale !!!' }).expect(201)).body;
    // Le commissionnaire signale l'avis (il ne peut pas le supprimer).
    const rep = await kaseba.agent
      .post('/api/reports', {
        target: { type: 'review', id: r.id },
        category: 'fake_review',
        details: 'Ce client a reçu sa commande, la remise est confirmée.',
      })
      .expect(201);
    expect(rep.body).toMatchObject({ status: 'open', organizationName: 'Kaseba Import' });
    await kaseba.agent
      .post('/api/reports', {
        target: { type: 'review', id: r.id },
        category: 'fake_review',
        details: 'Doublon de signalement en cours.',
      })
      .expect(409);
    await ruth.agent
      .post('/api/reports', {
        target: { type: 'review', id: r.id },
        category: 'other',
        details: 'Je signale mon propre avis.',
      })
      .expect(400);

    const admin = await makeAdmin(t, await actor(t, 'Admin'));
    const list = await admin.agent.get('/api/admin/reports?status=open').expect(200);
    expect(list.body.items[0]).toMatchObject({
      targetType: 'review',
      review: { rating: 1, status: 'published' },
    });
    const overview = await admin.agent.get('/api/admin/overview').expect(200);
    expect(overview.body.queue).toMatchObject({ openReports: 1, nextReportId: rep.body.id });

    await admin.agent.post(`/api/admin/reviews/${r.id}/hide`, { reason: 'x' }).expect(400);
    await admin.agent
      .post(`/api/admin/reviews/${r.id}/hide`, {
        reason: 'Remise confirmée par code : avis contredit.',
      })
      .expect(204);
    await admin.agent
      .post(`/api/admin/reports/${rep.body.id}/resolve`, {
        decision: 'resolved',
        resolution: 'Avis masqué après vérification.',
      })
      .expect(204);
    await admin.agent
      .post(`/api/admin/reports/${rep.body.id}/resolve`, {
        decision: 'dismissed',
        resolution: 'Second traitement refusé.',
      })
      .expect(409);

    expect(await publicReviews()).toEqual([]);
    expect((await t.agent().get(`/api/commissioners/${slugK}`).expect(200)).body.reviews).toEqual({
      average: null,
      count: 0,
    });
    // L'auteur voit son avis masqué, avec le motif ; le signaleur voit le traitement.
    const own = await ruth.agent.get(`/api/orders/${orderId}`).expect(200);
    expect(own.body.review).toMatchObject({ status: 'hidden' });
    const reports = await kaseba.agent.get('/api/reports/mine').expect(200);
    expect(reports.body[0]).toMatchObject({ status: 'resolved' });
    const audit = await t.prisma.auditLog.findMany({
      where: { action: { in: ['admin.review_hidden', 'admin.report_resolved'] } },
      select: { action: true, reason: true },
    });
    expect(audit).toHaveLength(2);
  });

  it('signalement d’un commissionnaire par son adresse ; invisible de l’organisation signalée', async () => {
    const rep = await ruth.agent
      .post('/api/reports', {
        target: { type: 'organization', slug: slugK },
        category: 'no_delivery',
        details: 'Payé il y a deux mois, aucune nouvelle.',
      })
      .expect(201);
    expect(rep.body.targetType).toBe('organization');
    expect((await kaseba.agent.get('/api/reports/mine').expect(200)).body).toEqual([]);
    await ruth.agent
      .post('/api/reports', {
        target: { type: 'organization', slug: 'inconnu' },
        category: 'fraud',
        details: 'Commissionnaire inexistant.',
      })
      .expect(404);
    await t
      .agent()
      .post('/api/reports', {
        target: { type: 'organization', slug: slugK },
        category: 'fraud',
        details: 'Sans compte, refusé.',
      })
      .expect(401);
  });

  it('signalements limités à 10 par heure et par compte', async () => {
    const other = await actor(t, 'Mwamba');
    const orgs: string[] = [];
    for (let i = 0; i < 11; i++) orgs.push(await createOrg(other, `Org ${i}`));
    const slugs = await Promise.all(orgs.map((o) => approveOrg(t, o)));
    for (let i = 0; i < 10; i++)
      await ruth.agent
        .post('/api/reports', {
          target: { type: 'organization', slug: slugs[i] },
          category: 'other',
          details: 'Signalement de test numéro ' + i,
        })
        .expect(201);
    await ruth.agent
      .post('/api/reports', {
        target: { type: 'organization', slug: slugs[10] },
        category: 'other',
        details: 'Un signalement de trop.',
      })
      .expect(429);
  });
});
