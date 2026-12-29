import { execFileSync } from 'node:child_process';
import { expect, test } from '@playwright/test';
import { acceptedOrderViaApi, login, shot } from './helpers';

const DB = process.env.E2E_DATABASE_URL ?? 'postgresql://konzia:konzia@localhost:5432/konzia_test';

test('P1-4 et R-11 : avis après une commande terminée, réponse, signalement', async ({
  browser,
  playwright,
}) => {
  test.setTimeout(120_000);
  const orgName = `Kaseba Import ${Date.now()}`;
  // Client : demande, devis accepté, commande — puis commande terminée (raccourci en base).
  const { orderId, slug, proEmail, email } = await acceptedOrderViaApi(playwright.request, orgName);
  execFileSync('psql', [
    DB,
    '-qc',
    `UPDATE orders SET status = 'completed' WHERE id = '${orderId}'`,
  ]);

  // --- Le client laisse son avis ---
  const client = await browser.newPage();
  await client.goto(`/connexion?suite=/commandes/${orderId}`);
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
