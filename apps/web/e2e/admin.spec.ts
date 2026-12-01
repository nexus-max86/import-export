import { expect, test } from '@playwright/test';
import {
  API,
  PASSWORD,
  shot,
  createOrgViaApi,
  login,
  makeAdminInDb,
  submitVerificationViaApi,
  totp,
  verifiedAccount,
} from './helpers';

test('écran 10 : un administrateur active sa MFA puis approuve un commissionnaire', async ({
  page,
  playwright,
}) => {
  test.setTimeout(120_000);
  const orgName = `Mwamba Express ${Date.now()}`;
  const setup = await playwright.request.newContext({ ignoreHTTPSErrors: true });
  const proEmail = await verifiedAccount(setup, 'Mwamba');
  await createOrgViaApi(setup, proEmail, orgName);
  await submitVerificationViaApi(setup, orgName);
  const adminEmail = await verifiedAccount(setup, 'Admin');
  makeAdminInDb(adminEmail);
  await setup.dispose();

  // Sans double authentification, la console renvoie vers la page de sécurité.
  await page.goto('/connexion?suite=/admin');
  await login(page, adminEmail);
  // Renvoi automatique vers la page de sécurité (première compilation de la page en dev : délai large).
  await expect(page.getByRole('heading', { name: 'Double authentification' })).toBeVisible({
    timeout: 30_000,
  });
  await page.getByRole('button', { name: 'Activer la double authentification' }).click();
  const secret = (await page.getByLabel('Clé secrète').textContent())!.replace(/\s/g, '');
  await page.getByLabel('Code à 6 chiffres').fill(totp(secret));
  await page.getByRole('button', { name: 'Activer' }).click();
  await expect(page.getByRole('heading', { name: 'Vue globale' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'À traiter' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Examiner le prochain' })).toBeVisible();
  await shot(page, '14-admin-vue-globale');

  // File des vérifications : le dossier envoyé est dans « À examiner ».
  await page.getByRole('link', { name: 'Vérifications', exact: true }).click();
  await page.getByLabel('Nom du commissionnaire').fill(orgName);
  await page.getByRole('button', { name: 'Chercher' }).click();
  await expect(page.getByRole('link', { name: orgName })).toBeVisible();

  // Dossier à vérifier → fiche → pièces → approbation.
  await page.getByRole('link', { name: 'Commissionnaires', exact: true }).click();
  await page.getByLabel('Afficher').selectOption({ label: 'Dossiers à vérifier' });
  await page.getByRole('link', { name: orgName }).click();
  await expect(page.getByText('RCCM (registre du commerce)', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Ouvrir' })).toHaveCount(2);
  await page.getByRole('button', { name: 'Approuver' }).click();
  await expect(page.getByText('Décision enregistrée et notifiée au responsable.')).toBeVisible();
  await shot(page, '15-admin-ecran-10');
  await expect(page.getByText('Approuvé', { exact: false }).first()).toBeVisible();

  // --- Signalements (R-11) : un utilisateur signale le commissionnaire approuvé ---
  const reporter = await playwright.request.newContext({ ignoreHTTPSErrors: true });
  const reporterEmail = await verifiedAccount(reporter, 'Signaleur');
  expect(
    (
      await reporter.post(`${API}/api/auth/login`, {
        headers: { 'x-konzia-csrf': '1' },
        data: { email: reporterEmail, password: PASSWORD },
      })
    ).status(),
  ).toBe(204);
  const slug = (
    (await (await reporter.get(`${API}/api/commissioners`)).json()) as {
      slug: string;
      name: string;
    }[]
  ).find((c) => c.name === orgName)!.slug;
  const details = `Paiement envoyé, plus de réponse (${Date.now()}).`;
  expect(
    (
      await reporter.post(`${API}/api/reports`, {
        headers: { 'x-konzia-csrf': '1' },
        data: { target: { type: 'organization', slug }, category: 'no_delivery', details },
      })
    ).status(),
  ).toBe(201);
  await reporter.dispose();

  await page.getByRole('link', { name: 'Signalements', exact: true }).click();
  const report = page.getByRole('listitem').filter({ hasText: details });
  await expect(report).toBeVisible();
  await expect(report.getByRole('link', { name: orgName })).toBeVisible();
  await shot(page, '15b-admin-signalements');
  await report.getByRole('button', { name: 'Classer sans suite' }).click();
  await report.getByLabel(/^Motif/).fill('Client recontacté : colis livré entre-temps.');
  await report.getByRole('button', { name: 'Confirmer' }).click();
  await expect(page.getByText('Classer sans suite : fait et journalisé.')).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: details })).toHaveCount(0);
  await page.getByRole('tab', { name: /Classé sans suite/ }).click();
  await expect(page.getByRole('listitem').filter({ hasText: details })).toContainText(
    'Client recontacté',
  );

  // Le journal montre la décision, filtrable par type d'objet.
  await page.getByRole('link', { name: 'Journal' }).click();
  await expect(page.getByText('admin.organization_approved').first()).toBeVisible();
  await page.getByLabel('Objet').selectOption({ label: 'Organisation' });
  await expect(page.getByText('admin.organization_approved').first()).toBeVisible();

  // Santé : sondes réelles et configuration en vigueur.
  await page.getByRole('link', { name: 'Santé', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Santé de la plateforme' })).toBeVisible();
  await expect(page.getByText('Opérationnelle').first()).toBeVisible();
  await shot(page, '16-admin-sante');
});
