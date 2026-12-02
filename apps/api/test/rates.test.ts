import { createTestApp, type TestContext } from './app';
import { actor, addMember, approveOrg, asOrg, createOrg, type Actor } from './fixtures';

/** Tarifs publiés sur le profil public (R-10). */
describe('Tarifs publiés', () => {
  let t: TestContext;
  let kaseba: Actor;
  let orgK: string;
  let slugK: string;

  const air = {
    mode: 'air',
    pricePerKg: 1200,
    currency: 'USD',
    leadTimeMinDays: 10,
    leadTimeMaxDays: 21,
  };
  const sea = {
    mode: 'sea',
    pricePerKg: 450,
    currency: 'USD',
    leadTimeMinDays: 45,
    leadTimeMaxDays: 70,
    note: 'Groupage mensuel',
  };
  const put = (who: Actor, rates: object[]) =>
    who.agent.put('/api/org/rates', { rates }).set(...asOrg(orgK));
  const publicRates = async () =>
    (await t.agent().get(`/api/commissioners/${slugK}`).expect(200)).body.rates;

  beforeAll(async () => {
    t = await createTestApp();
  });
  beforeEach(async () => {
    await t.reset();
    kaseba = await actor(t, 'Kaseba');
    orgK = await createOrg(kaseba, 'Kaseba Import');
    slugK = await approveOrg(t, orgK);
  });
  afterAll(async () => {
    await t.app.close();
  });

  it('le propriétaire publie ses tarifs ; ils apparaissent sur le profil public, triés', async () => {
    const res = await put(kaseba, [air, sea]).expect(200);
    expect(res.body.map((r: { mode: string }) => r.mode)).toEqual(['sea', 'air']);
    expect(await publicRates()).toMatchObject([
      { mode: 'sea', pricePerKg: 450, note: 'Groupage mensuel' },
      { mode: 'air', pricePerKg: 1200, leadTimeMaxDays: 21 },
    ]);
    const list = await t.agent().get('/api/commissioners').expect(200);
    expect(list.body.find((c: { slug: string }) => c.slug === slugK).rates).toHaveLength(2);

    // Un mode absent n'est plus publié ; une modification remplace l'ancien tarif.
    await put(kaseba, [{ ...air, pricePerKg: 1100 }]).expect(200);
    expect(await publicRates()).toMatchObject([{ mode: 'air', pricePerKg: 1100 }]);
    const audit = await t.prisma.auditLog.count({ where: { action: 'org.rates_updated' } });
    expect(audit).toBe(2);
  });

  it('refuse un délai incohérent, un mode en double, et un autre rôle que le propriétaire', async () => {
    await put(kaseba, [{ ...air, leadTimeMinDays: 30, leadTimeMaxDays: 10 }]).expect(400);
    await put(kaseba, [air, air]).expect(400);
    await put(kaseba, [{ ...air, mode: 'train' }]).expect(400);
    const vendeuse = await actor(t, 'Vendeuse');
    await addMember(t, orgK, vendeuse.userId, 'sales');
    await put(vendeuse, [air]).expect(403);
    expect(
      (
        await vendeuse.agent
          .get('/api/org/rates')
          .set(...asOrg(orgK))
          .expect(200)
      ).body,
    ).toEqual([]);
  });

  it('les tarifs d’un commissionnaire non approuvé ne sont pas publics', async () => {
    const other = await actor(t, 'Mwamba');
    const orgM = await createOrg(other, 'Mwamba Cargo');
    await other.agent
      .put('/api/org/rates', { rates: [air] })
      .set(...asOrg(orgM))
      .expect(200);
    const list = await t.agent().get('/api/commissioners').expect(200);
    expect(list.body.map((c: { name: string }) => c.name)).not.toContain('Mwamba Cargo');
    const anon = await t.prisma.$queryRaw<{ n: bigint }[]>`
      SELECT count(*) AS n FROM organization_rates WHERE organization_id = ${orgM}::uuid`;
    // La ligne existe (vue du propriétaire du schéma) ; l’isolation anonyme est vérifiée par tenancy.test.ts.
    expect(Number(anon[0]!.n)).toBe(1);
  });
});
