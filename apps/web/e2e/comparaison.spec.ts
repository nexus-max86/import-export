import { expect, test, type APIRequestContext } from '@playwright/test';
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

/** Devis complet envoyé par un commissionnaire (montants en centimes de dollar). */
async function sendQuote(
  pro: APIRequestContext,
  orgId: string,
  request: { id: string; items: { id: string }[] },
  opts: { shipping: number; leadMax: number; customs?: boolean },
) {
  const headers = { ...CSRF, 'x-konzia-org': orgId };
  const q = await pro.post(`${API}/api/org/requests/${request.id}/quote`, { headers });
  expect(q.status()).toBe(201);
  const id = (await q.json()).id as string;
  const lines = [
    {
      kind: 'product',
      quoteRequestItemId: request.items[0]!.id,
      description: 'Robe midi plissée, M',
      quantity: 2,
      unitAmount: 1549,
    },
    { kind: 'service_fee', description: 'Commission', quantity: 1, unitAmount: 500 },
    {
      kind: 'international_shipping',
      description: 'Transport aérien',
      quantity: 1,
      unitAmount: opts.shipping,
      isEstimate: true,
    },
    ...(opts.customs
      ? [{ kind: 'customs_estimate', description: 'Douane', quantity: 1, unitAmount: 800 }]
      : []),
  ];
  const draft = await pro.put(`${API}/api/org/quotes/${id}/draft`, {
    headers,
    data: {
      currency: 'USD',
      validUntil: new Date(Date.now() + 5 * 86_400_000).toISOString(),
      leadTimeMinDays: 10,
      leadTimeMaxDays: opts.leadMax,
      lines,
    },
  });
  expect(draft.status()).toBe(200);
  expect((await pro.post(`${API}/api/org/quotes/${id}/send`, { headers })).status()).toBe(201);
}

async function proWithOrg(ctx: APIRequestContext, person: string, orgName: string) {
  const email = await verifiedAccount(ctx, person);
  await createOrgViaApi(ctx, email, orgName);
  approveOrgInDb(orgName);
  const orgs = (await (await ctx.get(`${API}/api/organizations/mine`)).json()) as {
    organizationId: string;
    name: string;
  }[];
  return orgs.find((o) => o.name === orgName)!.organizationId;
}

test('EF-52 : le client compare deux devis côte à côte, sans addition des montants', async ({
  browser,
  playwright,
}) => {
  test.setTimeout(120_000);
  const suffix = Date.now();
  const nameA = `Kaseba Import ${suffix}`;
  const nameB = `Mwamba Cargo ${suffix}`;
  const proA = await playwright.request.newContext();
  const proB = await playwright.request.newContext();
  const customer = await playwright.request.newContext();
  const orgA = await proWithOrg(proA, 'Kaseba', nameA);
  const orgB = await proWithOrg(proB, 'Mwamba', nameB);

  const directory = (await (await customer.get(`${API}/api/commissioners`)).json()) as {
    slug: string;
    name: string;
  }[];
  const slugs = [nameA, nameB].map((n) => directory.find((d) => d.name === n)!.slug);

  // Client : compte, ville, puis demande envoyée aux deux commissionnaires.
  const email = await verifiedAccount(customer, 'Ruth');
  expect(
    (
      await customer.post(`${API}/api/auth/login`, {
        headers: CSRF,
        data: { email, password: PASSWORD },
      })
    ).status(),
  ).toBe(204);
  const cities = (await (await customer.get(`${API}/api/cities`)).json()) as {
    id: string;
    name: string;
  }[];
  const lub = cities.find((c) => c.name === 'Lubumbashi')!;
  expect(
    (
      await customer.put(`${API}/api/me/profile`, {
        headers: CSRF,
        data: { displayName: 'Ruth Kabeya', cityId: lub.id },
      })
    ).status(),
  ).toBe(200);
  const draft = await customer.post(`${API}/api/requests/draft/items`, {
    headers: CSRF,
    data: { source: 'manual', title: 'Robe midi plissée', quantity: 2 },
  });
  expect(draft.status()).toBe(201);
  const request = (await draft.json()) as { id: string; items: { id: string }[] };
  expect(
    (
      await customer.post(`${API}/api/requests/${request.id}/send`, {
        headers: CSRF,
        data: { commissioners: slugs },
      })
    ).status(),
  ).toBe(201);

  // A : moins cher mais plus lent, sans douane ; B : plus cher, plus rapide, douane comprise.
  await sendQuote(proA, orgA, request, { shipping: 1500, leadMax: 25 });
  await sendQuote(proB, orgB, request, { shipping: 2500, leadMax: 14, customs: true });
  // Tarifs publiés par A (R-10), visibles sur son profil public.
  expect(
    (
      await proA.put(`${API}/api/org/rates`, {
        headers: { ...CSRF, 'x-konzia-org': orgA },
        data: {
          rates: [
            {
              mode: 'sea',
              pricePerKg: 450,
              currency: 'USD',
              leadTimeMinDays: 45,
              leadTimeMaxDays: 70,
              note: 'Groupage mensuel',
            },
          ],
        },
      })
    ).status(),
  ).toBe(200);
  // proA reste ouvert : il modifie ses tarifs plus loin (lecture fraîche des profils).
  await Promise.all([proB.dispose(), customer.dispose()]);

  const page = await browser.newPage();
  await page.goto(`/connexion?suite=/demandes/${request.id}`);
  await login(page, email);
  const table = page.getByRole('table', { name: 'Comparaison des devis par commissionnaire' });
  await expect(table).toBeVisible();
  await expect(table.getByRole('columnheader', { name: new RegExp(nameA) })).toBeVisible();
  await expect(table.getByRole('columnheader', { name: new RegExp(nameB) })).toBeVisible();
  // Totaux : A = 30,98 + 5 + 15 = 50,98 ; B = 30,98 + 5 + 25 + 8 = 68,98. Jamais additionnés.
  const total = table.getByRole('row', { name: /^Total/ });
  await expect(total).toContainText('50,98');
  await expect(total).toContainText('68,98');
  await expect(total).toContainText('Moins cher');
  await expect(page.getByText('119,96', { exact: false })).toHaveCount(0);
  await expect(table.getByRole('row', { name: /^Douane/ })).toContainText('Non indiqué');
  await expect(table.getByRole('row', { name: /^Délai annoncé/ })).toContainText('Plus rapide');
  await shot(page, '05b-client-comparaison-devis');

  // --- Accueil public (rendu serveur) et recherche universelle ---
  await page.goto('/');
  await expect(
    page.getByRole('heading', { name: 'Achetez à l’international, sans mauvaise surprise.' }),
  ).toBeVisible();
  await expect(page.getByRole('link', { name: 'Mon compte' })).toBeVisible();
  await shot(page, '00-accueil');
  // Un lien collé est reconnu, nettoyé, puis prérempli dans la demande de devis.
  await page
    .getByRole('searchbox', { name: 'Rechercher sur Konzia' })
    .fill('Regarde https://fr.shein.com/Robe-Midi-p-2814455.html?utm_source=wa');
  await page.getByRole('searchbox', { name: 'Rechercher sur Konzia' }).press('Enter');
  await expect(page.getByRole('heading', { name: 'Lien SHEIN reconnu' })).toBeVisible();
  await page.getByRole('link', { name: 'Demander un devis pour cet article' }).click();
  await expect(page.getByLabel('Lien du produit')).toHaveValue(
    'https://fr.shein.com/Robe-Midi-p-2814455.html',
  );
  // Un mot cherche dans l'annuaire réel (pas de catalogue inventé).
  await page.goto(`/recherche?q=${encodeURIComponent(nameB)}`);
  await expect(page.getByRole('link', { name: new RegExp(nameB) })).toBeVisible();
  await expect(
    page.getByText('Konzia n’a pas de catalogue d’articles', { exact: false }),
  ).toBeVisible();
  await shot(page, '00b-recherche');

  // Aide : depuis le pied de page, une question s'ouvre et renvoie vers « Mes colis ».
  await page.getByRole('contentinfo').getByRole('link', { name: 'Aide' }).click();
  await expect(page.getByRole('heading', { name: 'Aide', exact: true })).toBeVisible();
  const tracking = page.locator('details', { hasText: 'Comment suivre mes articles ?' });
  await tracking.getByText('Comment suivre mes articles ?').click();
  await expect(tracking.getByRole('link', { name: 'Mes colis' })).toHaveAttribute('href', '/colis');
  await expect(page.getByRole('link', { name: 'Écrire à Konzia sur WhatsApp' })).toHaveAttribute(
    'href',
    /^https:\/\/wa\.me\/243901951088\?text=/,
  );
  await shot(page, '00d-aide');

  await page.goto(`/commissionnaires/${slugs[0]}`);
  const rates = page.getByRole('table', { name: 'Tarifs publiés par mode de transport' });
  await expect(rates).toContainText('Bateau');
  await expect(rates).toContainText('4,50');
  await expect(rates).toContainText('45–70 jours');
  await expect(page.getByText(/le devis fait foi|devis détaillé/).first()).toBeVisible();

  // --- Rendu côté serveur : le HTML brut (sans JavaScript) contient déjà les données ---
  const profileHtml = await (await page.request.get(`/commissionnaires/${slugs[0]}`)).text();
  expect(profileHtml).toContain(nameA);
  expect(profileHtml).toContain('Groupage mensuel');
  expect(profileHtml).toContain(`<title>${nameA} — commissionnaire vérifié | Konzia</title>`);
  const directoryHtml = await (await page.request.get('/commissionnaires?site=shein')).text();
  expect(directoryHtml).toContain('Commissionnaires vérifiés');
  // Lecture fraîche à chaque visite : un tarif modifié apparaît aussitôt sur le profil.
  expect(
    (
      await proA.put(`${API}/api/org/rates`, {
        headers: { ...CSRF, 'x-konzia-org': orgA },
        data: {
          rates: [
            {
              mode: 'sea',
              pricePerKg: 450,
              currency: 'USD',
              leadTimeMinDays: 45,
              leadTimeMaxDays: 70,
              note: 'Départ chaque lundi',
            },
          ],
        },
      })
    ).status(),
  ).toBe(200);
  await proA.dispose();
  expect(await (await page.request.get(`/commissionnaires/${slugs[0]}`)).text()).toContain(
    'Départ chaque lundi',
  );
  expect((await page.request.get('/commissionnaires/inconnu-0')).status()).toBe(404);
  const robots = await (await page.request.get('/robots.txt')).text();
  expect(robots).toContain('Disallow: /admin');
  expect(robots).toContain('/sitemap.xml');
  const sitemap = await (await page.request.get('/sitemap.xml')).text();
  expect(sitemap).toContain(`/commissionnaires/${slugs[0]}</loc>`);
  await page.goto('/commissionnaires');
  await shot(page, '00c-annuaire');
});
