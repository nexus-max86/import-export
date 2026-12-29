import { expect, test } from '@playwright/test';
import { acceptedOrderViaApi, login, makeAdminInDb, shot, totp, verifiedAccount } from './helpers';

// Photo minimale (PNG 1 × 1) jointe comme preuve.
const PHOTO = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

test('P1-7 : litige ouvert par le client, réponse du commissionnaire, décision et clôture par Konzia', async ({
  browser,
  playwright,
}) => {
  test.setTimeout(180_000);
  const orgName = `Kaseba Import ${Date.now()}`;
  const { orderId, proEmail, email } = await acceptedOrderViaApi(playwright.request, orgName);
  const setup = await playwright.request.newContext();
  const adminEmail = await verifiedAccount(setup, 'Admin');
  makeAdminInDb(adminEmail);
  await setup.dispose();

  // --- Le client signale un article abîmé, avec une photo ---
  const client = await browser.newPage();
  await client.goto(`/connexion?suite=/commandes/${orderId}`);
  await login(client, email);
  await client.getByRole('button', { name: 'Signaler un problème sur cette commande' }).click();
  await client.getByLabel('Type de problème').selectOption({ label: 'Article abîmé' });
  await client.getByLabel('Que s’est-il passé ?').fill('La robe est arrivée déchirée au col.');
  await client
    .getByLabel('Photos ou documents (facultatif, 5 au maximum)')
    .setInputFiles({ name: 'robe-dechiree.png', mimeType: 'image/png', buffer: PHOTO });
  await client.getByRole('button', { name: 'Envoyer le signalement' }).click();
  await expect(client.getByRole('heading', { name: 'Litige', exact: true })).toBeVisible();
  const disputeId = new URL(client.url()).pathname.split('/').at(-1)!;
  await expect(client.getByText('En attente du commissionnaire')).toBeVisible();
  await expect(client.getByText('La robe est arrivée déchirée au col.')).toBeVisible();
  await expect(client.getByRole('button', { name: 'robe-dechiree.png' })).toBeVisible();
  // Retour sur la commande : le litige en cours y est signalé, sans second formulaire.
  await client.goto(`/commandes/${orderId}`);
  await expect(client.getByRole('link', { name: /Litige en cours/ })).toBeVisible();
  await expect(
    client.getByRole('button', { name: 'Signaler un problème sur cette commande' }),
  ).toHaveCount(0);
  await client.goto(`/litiges/${disputeId}`);
  await shot(client, '22-client-litige');

  // --- Le commissionnaire répond : le litige passe à l'examen de Konzia ---
  const pro = await browser.newPage();
  await pro.goto('/connexion?suite=/pro');
  await login(pro, proEmail);
  await pro.getByRole('button', { name: new RegExp(orgName) }).click();
  await pro.goto('/pro/litiges');
  await pro.getByRole('link', { name: /Article abîmé/ }).click();
  await expect(pro.getByText('La robe est arrivée déchirée au col.')).toBeVisible();
  await pro.getByLabel('Votre message').fill('Nous remplaçons la robe au prochain départ.');
  await pro.getByRole('button', { name: 'Envoyer', exact: true }).click();
  await expect(pro.getByText('Nous remplaçons la robe au prochain départ.')).toBeVisible();
  await expect(pro.getByText('En cours d’examen par Konzia')).toBeVisible();
  await shot(pro, '23-pro-litige');

  // --- Konzia (double authentification active) rend sa décision, puis clôt ---
  const admin = await browser.newPage();
  await admin.goto('/connexion?suite=/admin');
  await login(admin, adminEmail);
  await expect(admin.getByRole('heading', { name: 'Double authentification' })).toBeVisible({
    timeout: 30_000,
  });
  await admin.getByRole('button', { name: 'Activer la double authentification' }).click();
  const secret = (await admin.getByLabel('Clé secrète').textContent())!.replace(/\s/g, '');
  await admin.getByLabel('Code à 6 chiffres').fill(totp(secret));
  await admin.getByRole('button', { name: 'Activer' }).click();
  await expect(admin.getByRole('heading', { name: 'Vue globale' })).toBeVisible();
  await admin.getByRole('link', { name: 'Litiges', exact: true }).click();
  await expect(admin.getByRole('link', { name: 'Article abîmé' }).first()).toBeVisible();
  await admin.goto(`/admin/litiges/${disputeId}`);
  await admin
    .getByLabel('Décision (communiquée aux deux parties)')
    .fill('Remplacement de la robe aux frais du commissionnaire.');
  await admin.getByRole('button', { name: 'Rendre la décision' }).click();
  await expect(
    admin.getByText('Décision de Konzia : Remplacement de la robe aux frais du commissionnaire.'),
  ).toBeVisible();
  await admin.getByRole('button', { name: 'Clore le litige' }).click();
  await expect(admin.getByText('Litige clos : plus de nouveaux messages.')).toBeVisible();
  await shot(admin, '24-admin-litige');

  // --- Le client voit la décision ; le litige clos n'accepte plus de message ---
  await client.reload();
  await expect(
    client.getByText('Décision de Konzia : Remplacement de la robe aux frais du commissionnaire.'),
  ).toBeVisible();
  await expect(client.getByText('Litige clos : plus de nouveaux messages.')).toBeVisible();
  await expect(client.getByLabel('Votre message')).toHaveCount(0);
});
