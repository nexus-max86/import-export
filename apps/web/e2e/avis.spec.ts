import { execFileSync } from 'node:child_process';
import { expect, test } from '@playwright/test';
import {
  API,
  PASSWORD,
  approveOrgInDb,
  createOrgViaApi,
  login,
  shot,
  verifiedAccount,
} from './helpers';

const CSRF = { 'x-konzia-csrf': '1' };
const DB = process.env.E2E_DATABASE_URL ?? 'postgresql://konzia:konzia@localhost:5432/konzia_test';

test('P1-4 et R-11 : avis après une commande terminée, réponse, signalement', async ({
  browser,
  playwright,
}) => {
  test.setTimeout(120_000);
  const orgName = `Kaseba Import ${Date.now()}`;
  const pro = await playwright.request.newContext();
  const customer = await playwright.request.newContext();
  const proEmail = await verifiedAccount(pro, 'Kaseba');
  await createOrgViaApi(pro, proEmail, orgName);
  approveOrgInDb(orgName);
  const orgs = (await (await pro.get(`${API}/api/organizations/mine`)).json()) as {
    organizationId: string;
    name: string;
  }[];
  const orgId = orgs.find((o) => o.name === orgName)!.organizationId;
  const slug = (
    (await (await customer.get(`${API}/api/commissioners`)).json()) as {
      slug: string;
      name: string;
    }[]
  ).find((d) => d.name === orgName)!.slug;

  // Client : demande, devis accepté, commande — puis commande terminée (raccourci en base).
  const email = await verifiedAccount(customer, 'Ruth');
  await customer.post(`${API}/api/auth/login`, {
    headers: CSRF,
    data: { email, password: PASSWORD },
  });
  const cities = (await (await customer.get(`${API}/api/cities`)).json()) as {
    id: string;
    name: string;
  }[];
  await customer.put(`${API}/api/me/profile`, {
    headers: CSRF,
    data: { displayName: 'Ruth Kabeya', cityId: cities.find((c) => c.name === 'Lubumbashi')!.id },
  });
  const draft = (await (
    await customer.post(`${API}/api/requests/draft/items`, {
      headers: CSRF,
      data: { source: 'manual', title: 'Robe midi plissée', quantity: 1 },
    })
  ).json()) as { id: string; items: { id: string }[] };
  expect(
    (
      await customer.post(`${API}/api/requests/${draft.id}/send`, {
        headers: CSRF,
        data: { commissioners: [slug] },
      })
    ).status(),
  ).toBe(201);
  const h = { ...CSRF, 'x-konzia-org': orgId };
  const q = (await (
    await pro.post(`${API}/api/org/requests/${draft.id}/quote`, { headers: h })
  ).json()) as { id: string };
  const saved = await pro.put(`${API}/api/org/quotes/${q.id}/draft`, {
    headers: h,
    data: {
      currency: 'USD',
      validUntil: new Date(Date.now() + 5 * 86_400_000).toISOString(),
      leadTimeMinDays: 10,
      leadTimeMaxDays: 20,
      lines: [
        {
          kind: 'product',
          quoteRequestItemId: draft.items[0]!.id,
          description: 'Robe midi plissée',
          quantity: 1,
          unitAmount: 2500,
        },
      ],
    },
  });
  expect(saved.status(), await saved.text()).toBe(200);
  const sent = (await (
    await pro.post(`${API}/api/org/quotes/${q.id}/send`, { headers: h })
  ).json()) as { current: { id: string } };
  const accepted = (await (
    await customer.post(`${API}/api/quotes/${q.id}/accept`, {
      headers: CSRF,
      data: { versionId: sent.current.id },
    })
  ).json()) as { orderId: string };
  execFileSync('psql', [
    DB,
    '-qc',
    `UPDATE orders SET status = 'completed' WHERE id = '${accepted.orderId}'`,
  ]);
  await Promise.all([pro.dispose(), customer.dispose()]);

  // --- Le client laisse son avis ---
  const client = await browser.newPage();
  await client.goto(`/connexion?suite=/commandes/${accepted.orderId}`);
  await login(client, email);
  await expect(
    client.getByRole('heading', { name: new RegExp(`Votre avis sur ${orgName}`) }),
  ).toBeVisible();
  await client.getByLabel('4 sur 5').check({ force: true });
  await client.getByLabel('Commentaire (facultatif)').fill('Rapide et honnête, je recommande.');
  await client.getByRole('button', { name: 'Publier mon avis' }).click();
  await expect(client.getByRole('heading', { name: 'Votre avis' })).toBeVisible();
  await expect(client.getByText('Ruth K.')).toBeVisible();

  // --- Profil public : moyenne et avis ; signalement possible ---
  await client.goto(`/commissionnaires/${slug}`);
  await expect(client.getByText('Rapide et honnête, je recommande.')).toBeVisible();
  await expect(client.getByText('1 avis', { exact: false }).first()).toBeVisible();
  await shot(client, '17-profil-avis');
  await client
    .getByRole('button', { name: 'Signaler ce commissionnaire à l’équipe Konzia' })
    .click();
  await client.getByLabel('Motif').selectOption({ label: 'Autre' });
  await client.getByLabel('Ce qui s’est passé').fill('Test de signalement de bout en bout.');
  await client.getByRole('button', { name: 'Envoyer le signalement' }).click();
  await expect(client.getByText('Signalement envoyé', { exact: false })).toBeVisible();

  // --- Le commissionnaire répond publiquement ---
  const page = await browser.newPage();
  await page.goto('/connexion?suite=/pro');
  await login(page, proEmail);
  await page.getByRole('button', { name: new RegExp(orgName) }).click();
  await page.goto('/pro/avis');
  await expect(page.getByText('Rapide et honnête, je recommande.')).toBeVisible();
  await page.getByRole('button', { name: 'Répondre publiquement' }).click();
  await page.getByLabel('Votre réponse (publique, une seule fois)').fill('Merci Ruth, à bientôt !');
  await page.getByRole('button', { name: 'Publier la réponse' }).click();
  await expect(page.getByText('Réponse du commissionnaire')).toBeVisible();
  await shot(page, '18-pro-avis');
});
