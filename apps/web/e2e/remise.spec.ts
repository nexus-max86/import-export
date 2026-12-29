import { expect, test } from '@playwright/test';
import { addMemberInDb, login, readyForHandoverViaApi, shot, verifiedAccount } from './helpers';

test('P1-1 : le livreur remet la commande avec le code du client, depuis son écran', async ({
  browser,
  playwright,
}) => {
  test.setTimeout(150_000);
  const orgName = `Kaseba Import ${Date.now()}`;
  const { orderId, orgId, email } = await readyForHandoverViaApi(playwright.request, orgName);
  const setup = await playwright.request.newContext();
  const courierEmail = await verifiedAccount(setup, 'Livreur');
  await setup.dispose();
  addMemberInDb(courierEmail, orgId, 'courier');

  // --- Le client voit son code ---
  const client = await browser.newPage();
  await client.goto(`/connexion?suite=/commandes/${orderId}`);
  await login(client, email);
  await expect(client.getByRole('heading', { name: 'Code de remise' })).toBeVisible();
  const code = (await client.locator('p[aria-label^="Code de remise"]').textContent())!.trim();

  // --- Le livreur arrive directement sur ses remises : adresse, articles, pas de montant ---
  const courier = await browser.newPage();
  await courier.goto('/connexion?suite=/pro');
  await login(courier, courierEmail);
  await courier.getByRole('button', { name: new RegExp(orgName) }).click();
  await expect(courier.getByRole('heading', { name: 'Remises', exact: true })).toBeVisible();
  await expect(courier.getByRole('heading', { name: 'Ruth Kabeya' })).toBeVisible();
  await expect(courier.getByText('Robe midi plissée × 1')).toBeVisible();
  await expect(courier.getByText(/USD/)).toHaveCount(0);
  // Navigation réduite à ce que le livreur peut ouvrir.
  await expect(courier.getByRole('link', { name: 'Paiements' })).toHaveCount(0);
  await expect(courier.getByRole('link', { name: 'Devis' })).toHaveCount(0);
  await shot(courier, '27-livreur-remises');

  await courier.getByLabel('Code donné par Ruth Kabeya').fill(code);
  await courier.getByRole('button', { name: 'Vérifier le code' }).click();
  await expect(courier.getByRole('heading', { name: 'Remises confirmées (1)' })).toBeVisible();
  await expect(courier.getByText('Rien à remettre pour l’instant')).toBeVisible();

  // --- Le client voit la remise confirmée ---
  await client.reload();
  await expect(client.getByText(/Remise confirmée par votre code le/)).toBeVisible();
});

test('P1-1 : le client confirme lui-même la réception quand personne n’a saisi son code', async ({
  browser,
  playwright,
}) => {
  test.setTimeout(150_000);
  const orgName = `Kaseba Import ${Date.now()}`;
  const { orderId, proEmail, email } = await readyForHandoverViaApi(playwright.request, orgName);

  const client = await browser.newPage();
  await client.goto(`/connexion?suite=/commandes/${orderId}`);
  await login(client, email);
  await client.getByRole('button', { name: 'J’ai reçu mes articles' }).click();
  await expect(
    client.getByText(/Confirmez seulement si vous avez tous vos articles/),
  ).toBeVisible();
  await shot(client, '28-client-confirme-reception');
  await client.getByRole('button', { name: 'Oui, j’ai reçu mes articles' }).click();
  await expect(
    client.getByText(/Vous avez confirmé la réception de vos articles le/),
  ).toBeVisible();

  // Le commissionnaire est prévenu et le voit sur la commande.
  const pro = await browser.newPage();
  await pro.goto('/connexion?suite=/pro');
  await login(pro, proEmail);
  await pro.getByRole('button', { name: new RegExp(orgName) }).click();
  await expect(pro.getByRole('heading', { name: 'Vue générale' })).toBeVisible();
  await pro.goto(`/pro/commandes/${orderId}`);
  await expect(
    pro.getByText(/Réception confirmée par le client dans l’application le/),
  ).toBeVisible();
});
