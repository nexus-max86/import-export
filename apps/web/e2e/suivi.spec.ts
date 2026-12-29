import { expect, test } from '@playwright/test';
import { acceptedOrderViaApi, login, shot } from './helpers';

test('P1-5 (R1) : lien de suivi sans compte, créé par le commissionnaire puis désactivé', async ({
  browser,
  playwright,
}) => {
  test.setTimeout(120_000);
  const orgName = `Kaseba Import ${Date.now()}`;
  const { orderId, proEmail } = await acceptedOrderViaApi(playwright.request, orgName);

  // --- Le commissionnaire crée le lien depuis la commande ---
  const pro = await browser.newPage();
  await pro.goto('/connexion?suite=/pro');
  await login(pro, proEmail);
  await pro.getByRole('button', { name: new RegExp(orgName) }).click();
  await expect(pro.getByRole('heading', { name: 'Vue générale' })).toBeVisible();
  await pro.goto(`/pro/commandes/${orderId}`);
  await expect(pro.getByRole('heading', { name: 'Lien de suivi pour le client' })).toBeVisible();
  await pro.getByRole('button', { name: 'Créer le lien de suivi' }).click();
  const linkText = pro.getByText(/\/suivi\/[A-Za-z0-9_-]{32}$/);
  await expect(linkText).toBeVisible();
  await expect(pro.getByText(/pas encore ouvert$/)).toBeVisible();
  const url = (await linkText.textContent())!.trim();
  await shot(pro, '25-pro-lien-suivi');

  // --- Le client l'ouvre sans compte : articles et étapes, aucun prix ---
  const visitor = await browser.newContext();
  const page = await visitor.newPage();
  await page.goto(new URL(url).pathname);
  await expect(page.getByRole('heading', { name: /^KZ-\d{4}-\d{6}$/ })).toBeVisible();
  await expect(page.getByText(`Suivi de commande · ${orgName}`)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Articles (1)' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Étapes de la commande' })).toBeVisible();
  await expect(page.getByText(/USD|CDF/)).toHaveCount(0);
  await shot(page, '26-suivi-sans-compte');

  // L'ouverture est signalée au commissionnaire ; la commande garde la trace du lien.
  await pro.reload();
  await expect(pro.getByText(/ouvert par le client le /)).toBeVisible();
  await expect(pro.getByText('Lien de suivi créé')).toBeVisible();

  // --- Désactivé : la page ne montre plus rien ---
  await pro.getByRole('button', { name: 'Désactiver le lien' }).click();
  await expect(pro.getByRole('button', { name: 'Créer le lien de suivi' })).toBeVisible();
  await page.reload();
  await expect(
    page.getByText('Ce lien de suivi n’est plus actif.', { exact: false }),
  ).toBeVisible();
  await expect(page.getByRole('heading', { name: /^KZ-/ })).toHaveCount(0);
  await visitor.close();
});
