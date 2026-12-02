import { expect, test } from '@playwright/test';
import { shot, approveOrgInDb, createOrgViaApi, login, verifiedAccount } from './helpers';

test('un client envoie une demande ; le commissionnaire la reçoit et l’ouvre', async ({
  browser,
  playwright,
}) => {
  // Parcours long : demande → devis → commande → ajustement → client géré.
  test.setTimeout(240_000);
  const suffix = Date.now();
  const orgName = `Kaseba Import ${suffix}`;
  const setup = await playwright.request.newContext({ ignoreHTTPSErrors: true });
  const proEmail = await verifiedAccount(setup, 'Kaseba');
  await createOrgViaApi(setup, proEmail, orgName);
  approveOrgInDb(orgName);
  const clientEmail = await verifiedAccount(setup, 'Ruth');
  await setup.dispose();

  // --- Client : profil (ville), puis demande ---
  const client = await browser.newPage();
  await client.goto('/connexion?suite=/compte/profil');
  await login(client, clientEmail);
  await client.locator('#profile-city').selectOption({ label: 'Lubumbashi' });
  await client.getByRole('button', { name: 'Enregistrer le profil' }).click();
  await expect(client.getByText('Profil enregistré.')).toBeVisible();

  await client.goto('/demande');
  await client
    .getByLabel('Lien du produit')
    .fill('Regarde https://fr.shein.com/Robe-Midi-p-2814455.html?utm_source=wa');
  await client.getByRole('button', { name: 'Lire le lien' }).click();
  // En production, le site peut refuser la lecture : le client complète alors à la main,
  // capture d'écran à l'appui (envoyée au stockage de fichiers chiffrés).
  const unreachable = client.getByText(/Site injoignable/);
  await expect(client.getByText('SHEIN reconnu').or(unreachable)).toBeVisible();
  if (await unreachable.isVisible()) {
    await client.getByLabel('Nom de l’article').fill('Robe midi plissée à col montant (exemple)');
    await client.getByLabel('Joindre une capture d’écran').setInputFiles({
      name: 'capture-shein.png',
      mimeType: 'image/png',
      buffer: Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
        'base64',
      ),
    });
    await expect(client.getByText('Capture : capture-shein.png', { exact: false })).toBeVisible();
  } else {
    await expect(client.getByText('Prix indicatif')).toBeVisible();
  }
  await client.getByLabel('Taille').fill('M');
  await client.getByLabel('Quantité').fill('2');
  await client.getByRole('button', { name: 'Ajouter à ma demande' }).click();
  await expect(client.getByText('Article ajouté à votre demande.')).toBeVisible();

  await client.getByRole('button', { name: 'Pas de lien ? Décrire l’article à la main' }).click();
  await client.getByLabel('Nom de l’article').fill('Organiseur de cuisine en bambou');
  await client.getByRole('button', { name: 'Ajouter à ma demande' }).click();
  await expect(client.getByRole('heading', { name: 'Articles (2)' })).toBeVisible();
  await shot(client, '01-client-demande');

  await client.getByRole('checkbox', { name: new RegExp(orgName) }).check();
  await client.getByRole('button', { name: 'Envoyer la demande' }).click();
  await expect(client.getByRole('heading', { name: /Demande du/ })).toBeVisible();
  await expect(client.getByText('Envoyée').first()).toBeVisible();

  // --- Commissionnaire ---
  const pro = await browser.newPage();
  await pro.goto('/connexion?suite=/pro');
  await login(pro, proEmail);
  await pro.getByRole('button', { name: new RegExp(orgName) }).click();
  await pro.getByRole('link', { name: 'Demandes', exact: true }).click();
  await expect(pro.getByRole('tab', { name: /À traiter\s*1/ })).toBeVisible();
  await expect(pro.getByRole('link', { name: 'Notifications, 1 non lue(s)' })).toBeVisible();
  await shot(pro, '02b-pro-demandes');
  await pro.getByRole('button', { name: /Ruth/ }).click();
  // Attendre la fiche : le titre du premier article figure aussi dans la liste.
  await expect(pro).toHaveURL(/\/pro\/demandes\/[0-9a-f-]{36}$/);
  await expect(pro.getByText('Robe midi plissée à col montant (exemple)')).toBeVisible();
  await expect(pro.getByText('Organiseur de cuisine en bambou')).toBeVisible();
  await expect(pro.getByText('Lue')).toBeVisible();
  await shot(pro, '03-pro-demande-recue');

  // Le client voit que sa demande a été lue.
  await client.reload();
  await expect(client.getByText('Lue')).toBeVisible();

  // --- Devis : pré-rempli, complété, envoyé (version figée) ---
  await pro.getByRole('button', { name: 'Préparer le devis' }).click();
  await expect(pro.getByRole('heading', { name: 'Devis · version 1' })).toBeVisible();
  const prices = pro.getByLabel('Prix unitaire (USD)');
  await prices.nth(0).fill('15,49');
  await prices.nth(1).fill('8,00');
  await prices.nth(2).fill('9,74');
  await prices.nth(3).fill('28,56');
  await prices.nth(4).fill('9,00');
  await expect(pro.getByText('Total').locator('..')).toContainText('86,28 USD');
  await shot(pro, '04-pro-devis');
  await pro.getByRole('button', { name: 'Enregistrer le brouillon' }).click();
  await expect(pro.getByText('Brouillon enregistré.')).toBeVisible();
  await pro.getByRole('button', { name: 'Envoyer le devis au client' }).click();
  await pro.getByRole('button', { name: /Confirmer l’envoi de 86,28 USD/ }).click();
  await expect(pro.getByText('Devis envoyé', { exact: true })).toBeVisible();
  await expect(pro.getByRole('button', { name: 'Corriger (nouvelle version)' })).toBeVisible();

  // --- Le client compare et accepte : la commande est créée ---
  await client.reload();
  await expect(client.getByRole('heading', { name: 'Devis reçu' })).toBeVisible();
  await expect(client.getByText('86,28 USD').first()).toBeVisible();
  await shot(client, '05-client-devis-recu');
  await client.getByRole('button', { name: 'Accepter ce devis' }).click();
  await client.getByRole('button', { name: 'Confirmer et créer la commande' }).click();
  await expect(client.getByRole('heading', { name: /^KZ-\d{4}-\d{6}$/ })).toBeVisible();
  await expect(client.getByText('En attente de paiement').first()).toBeVisible();
  await expect(client.getByText(/· Devis version 1 accepté$/)).toBeVisible();

  await pro.getByRole('link', { name: 'Commandes', exact: true }).click();
  await pro.getByRole('button', { name: /KZ-\d{4}-\d{6}/ }).click();
  await pro.getByRole('link', { name: 'Ouvrir la fiche' }).click();

  // --- Ajustement de prix : sans effet avant l'accord du client ---
  await pro.getByRole('button', { name: 'Proposer un ajustement de prix' }).click();
  await pro.getByLabel('Montant (USD)').fill('5,00');
  await pro.getByLabel('Raison (visible du client)').fill('Douane plus élevée que prévu');
  await pro.getByRole('button', { name: 'Envoyer la proposition' }).click();
  await expect(pro.getByText('En attente de la réponse du client.')).toBeVisible();

  await client.reload();
  await expect(
    client.getByText('Nouveau montant si vous acceptez : 91,28 USD.', { exact: false }),
  ).toBeVisible();
  await client.getByRole('button', { name: 'Accepter l’ajustement' }).click();
  await expect(client.getByText('ajustements acceptés', { exact: false })).toBeVisible();
  await expect(client.getByText('91,28 USD').first()).toBeVisible();

  // --- Paiement direct : déclaré par le client, confirmé par le commissionnaire ---
  await expect(client.getByLabel('Montant payé')).toHaveValue('91,28');
  await client.getByLabel('Référence de la transaction').fill('MP241121.1042.K93811');
  await client.getByRole('button', { name: 'Envoyer mon paiement' }).click();
  await expect(client.getByText('Paiement envoyé.', { exact: false })).toBeVisible();
  await expect(client.getByText('Paiement à vérifier').first()).toBeVisible();

  await pro.getByRole('link', { name: 'Paiements', exact: true }).click();
  await expect(pro.getByRole('heading', { name: 'À vérifier (1)' })).toBeVisible();
  await expect(pro.getByText('Ruth', { exact: false }).first()).toBeVisible();
  await pro.getByRole('button', { name: 'Confirmer la réception' }).click();
  await expect(pro.getByText('Paiement de 91,28 USD confirmé.')).toBeVisible();
  await pro.getByRole('tab', { name: /Tous les paiements/ }).click();
  await expect(pro.getByText('Confirmé').first()).toBeVisible();
  await shot(pro, '06-pro-paiements');
  await pro.getByRole('tab', { name: /Soldes clients/ }).click();
  await expect(pro.getByText('Aucun solde en attente')).toBeVisible();

  await client.reload();
  await expect(client.getByText('Payée').first()).toBeVisible();
  await shot(client, '07-client-commande-payee');

  await pro.getByRole('link', { name: 'Commandes', exact: true }).click();
  await pro
    .getByRole('button', { name: /KZ-\d{4}-\d{6}/ })
    .first()
    .click();
  await pro.getByRole('link', { name: 'Ouvrir la fiche' }).click();
  await pro.getByRole('button', { name: 'Passer à « Achat en cours »' }).click();
  await expect(pro.getByText('Achat en cours').first()).toBeVisible();

  // --- Demande saisie pour un client géré (reçue par WhatsApp) ---
  await pro.getByRole('link', { name: 'Clients' }).click();
  await pro.getByRole('button', { name: 'Ajouter un client' }).click();
  await pro.getByLabel('Nom complet').fill('Patrick Mbuyi');
  await pro.getByLabel('Numéro WhatsApp').fill('081 234 5678');
  await pro.getByRole('button', { name: 'Enregistrer le client' }).click();
  await expect(pro.getByText('Patrick Mbuyi ajouté.')).toBeVisible();
  await pro.getByRole('link', { name: 'Demandes', exact: true }).click();
  await pro.getByRole('button', { name: 'Nouvelle demande pour un client' }).click();
  await pro.getByLabel('Client', { exact: true }).selectOption({ label: 'Patrick Mbuyi' });
  await pro.getByLabel('Article', { exact: true }).fill('Chaussures de sécurité');
  await pro.getByLabel('Quantité').fill('3');
  await pro.getByRole('button', { name: 'Créer la demande' }).click();
  await expect(pro.getByRole('heading', { name: 'Patrick Mbuyi' })).toBeVisible();
  await expect(pro.getByText('En cours d’évaluation')).toBeVisible();

  // Devis puis accord du client géré (reçu par WhatsApp) : la commande est créée.
  await pro.getByRole('button', { name: 'Préparer le devis' }).click();
  await pro.getByLabel('Prix unitaire (USD)').first().fill('25,00');
  await pro.getByRole('button', { name: 'Envoyer le devis au client' }).click();
  await pro.getByRole('button', { name: /Confirmer l’envoi de/ }).click();
  await expect(pro.getByRole('heading', { name: 'Le client a donné son accord ?' })).toBeVisible();
  await pro.getByLabel('Comment le client a accepté').fill('Accord par WhatsApp');
  await pro.getByRole('button', { name: 'Enregistrer l’accord et créer la commande' }).click();
  await expect(pro.getByRole('heading', { name: /^KZ-\d{4}-\d{6}$/ })).toBeVisible();
  await expect(
    pro.getByText('Devis version 1 accepté · Accord par WhatsApp', { exact: false }),
  ).toBeVisible();
  await shot(pro, '08-pro-commande-client-gere-whatsapp');

  // --- Message WhatsApp prérempli selon l'étape (R6) : ici, rappel de paiement ---
  await expect(pro.getByRole('heading', { name: 'Écrire au client sur WhatsApp' })).toBeVisible();
  await expect(pro.getByLabel('Texte (modifiable)')).toHaveValue(
    /^Bonjour Patrick, il reste 75,00 USD à payer/,
  );
  await expect(pro.getByRole('link', { name: 'Ouvrir dans WhatsApp' })).toHaveAttribute(
    'href',
    /^https:\/\/wa\.me\/243812345678\?text=Bonjour%20Patrick%2C%20il%20reste/,
  );

  // --- Règle d'achat : le commissionnaire avance l'argent pour ce client géré ---
  await pro.getByRole('radio', { name: /Achat sur mes fonds propres/ }).check();
  await pro.getByRole('button', { name: 'Enregistrer la règle' }).click();
  await expect(pro.getByText('Règle d’achat modifiée')).toBeVisible();

  // --- Entrepôt (R-3) : créé avant la réception, pour contrôler les articles à leur arrivée ---
  await pro.getByRole('link', { name: 'Entrepôt', exact: true }).click();
  await pro.getByRole('tab', { name: /Entrepôts/ }).click();
  await pro.getByLabel('Nom').fill('Entrepôt Guangzhou');
  await pro.getByLabel('Ville (facultatif)').fill('Guangzhou');
  await pro.getByRole('button', { name: 'Créer l’entrepôt' }).click();
  await expect(pro.getByText('Entrepôt créé.')).toBeVisible();

  // --- Achat groupé chez un vendeur : articles de deux commandes dans un même panier ---
  await pro.getByRole('link', { name: 'Achats', exact: true }).click();
  await pro.getByRole('checkbox', { name: /Acheter Robe/ }).check();
  await pro.getByRole('checkbox', { name: /Acheter Organiseur/ }).check();
  await pro.getByRole('checkbox', { name: /Acheter Chaussures/ }).check();
  await pro.getByLabel('Site').selectOption({ label: 'SHEIN' });
  await pro.getByLabel('Boutique ou vendeur').fill('SHEIN');
  await pro.getByLabel('Montant payé au vendeur').fill('118,40');
  await pro.getByRole('button', { name: 'Enregistrer l’achat' }).click();
  await expect(pro.getByText('Aucun article à acheter pour l’instant.')).toBeVisible();
  await pro.getByRole('tab', { name: /En cours/ }).click();
  await expect(pro.getByText(/118,40/).first()).toBeVisible();
  await shot(pro, '09-pro-achats');
  await pro.getByRole('button', { name: /SHEIN/ }).first().click();
  await pro.getByRole('button', { name: 'Réception à l’entrepôt' }).click();
  // Réception sans contrôle : les articles seront contrôlés depuis l'écran Entrepôt.
  await pro
    .getByLabel('Entrepôt de réception')
    .selectOption({ label: 'Sans contrôle pour l’instant' });
  await pro.getByRole('button', { name: 'Enregistrer la réception' }).click();
  await expect(pro.getByText('Réception enregistrée.')).toBeVisible();
  await expect(pro.getByRole('dialog').getByText('Reçu', { exact: true })).toBeVisible();
  await pro.keyboard.press('Escape');
  // Contrôle après coup (R-3) : un article conforme avec son emplacement, un autre endommagé.
  await pro.getByRole('link', { name: 'Entrepôt', exact: true }).click();
  await expect(pro.getByRole('tab', { name: /À contrôler\s*3/ })).toBeVisible();
  await pro.getByRole('button', { name: /^Chaussures de sécurité/ }).click();
  const control = pro.getByRole('dialog', { name: 'Contrôler des articles reçus' });
  await control.getByLabel('Emplacement').fill('B-12');
  await control.getByRole('button', { name: 'Enregistrer le contrôle' }).click();
  await expect(pro.getByText('1 article(s) contrôlé(s).')).toBeVisible();
  await pro.getByRole('button', { name: /^Robe midi plissée/ }).click();
  await control.getByLabel(/^État de /).selectOption({ label: 'Endommagé' });
  await control.getByLabel('Problème constaté (obligatoire)').fill('Couture déchirée');
  await control.getByRole('button', { name: 'Enregistrer le contrôle' }).click();
  await expect(pro.getByRole('tab', { name: /Endommagés ou incomplets\s*1/ })).toBeVisible();
  await expect(pro.getByRole('tab', { name: /À contrôler\s*1/ })).toBeVisible();
  await pro.getByRole('tab', { name: /Disponibles/ }).click();
  await expect(
    pro.getByRole('button', {
      name: /Chaussures de sécurité.*3 contrôlé\(s\).*Entrepôt Guangzhou · B-12/,
    }),
  ).toBeVisible();
  await shot(pro, '09b-pro-entrepot');

  // Le client voit l'avancement, jamais le coût réel ni la boutique.
  await client.reload();
  await expect(client.getByText('Achetée').first()).toBeVisible();
  await expect(client.getByText('118,40', { exact: false })).toHaveCount(0);

  // --- Colis partagé par deux clients (écran 09) ---
  await pro.getByRole('link', { name: 'Colis', exact: true }).click();
  await expect(pro.getByText(/attendent? d’être mis en colis/)).toBeVisible();
  await pro.getByRole('button', { name: 'Nouveau colis' }).click();
  await pro.getByLabel('Diviseur volumétrique du transporteur').selectOption('6000');
  await pro.getByRole('button', { name: 'Créer le colis' }).click();
  await expect(pro.getByRole('heading', { name: /^KZ-P-[0-9A-Z]{6}$/ })).toBeVisible();
  await pro.getByRole('checkbox', { name: /Mettre en colis Robe/ }).check();
  await pro.getByRole('checkbox', { name: /Mettre en colis Organiseur/ }).check();
  await pro.getByRole('checkbox', { name: /Mettre en colis Chaussures/ }).check();
  await pro.getByRole('button', { name: 'Ajouter au colis' }).click();
  await expect(pro.getByText('Articles ajoutés au colis.')).toBeVisible();
  await expect(pro.getByRole('heading', { name: 'Articles dans ce colis (3)' })).toBeVisible();
  await expect(pro.getByText('Patrick Mbuyi · client géré')).toBeVisible();
  await pro.getByLabel('Poids (kg)').fill('2,5');
  await pro.getByLabel('Longueur (cm)').fill('30');
  await pro.getByLabel('Largeur (cm)').fill('20');
  await pro.getByLabel('Hauteur (cm)').fill('30');
  await expect(
    pro.getByText('Poids volumétrique (÷ 6 000) : 3,0 kg', { exact: false }),
  ).toBeVisible();
  await pro.getByRole('button', { name: 'Enregistrer les mesures' }).click();
  await expect(pro.getByText('Mesures enregistrées.')).toBeVisible();
  await pro
    .getByRole('combobox', { name: /^Étape/ })
    .selectOption({ label: 'Reçu à l’entrepôt d’origine' });
  await pro.getByLabel('Lieu (facultatif)').fill('Guangzhou');
  await pro.getByRole('button', { name: 'Enregistrer l’étape' }).click();
  await expect(pro.getByText('Étape enregistrée.')).toBeVisible();
  await pro.getByRole('button', { name: 'Fermer le colis' }).click();
  await expect(pro.getByText('Colis fermé.')).toBeVisible();
  await shot(pro, '10-pro-colis');
  await pro.getByRole('link', { name: 'Colis', exact: true }).click();
  await pro.getByRole('tab', { name: /À expédier/ }).click();
  await expect(pro.getByText('Fermé, à expédier').first()).toBeVisible();
  await shot(pro, '10b-pro-colis-liste');

  await client.reload();
  await expect(client.getByText('En préparation logistique').first()).toBeVisible();

  // --- Expédition : une étape enregistrée une fois vaut pour tous ses colis ---
  await pro.getByRole('link', { name: 'Expéditions', exact: true }).click();
  await expect(pro.getByText(/colis fermés? en attente/)).toBeVisible();
  await pro.getByRole('button', { name: 'Nouvelle expédition' }).click();
  await pro.getByLabel('Départ').fill('Guangzhou');
  await pro.getByLabel('Arrivée').fill('Lubumbashi');
  await pro.getByRole('button', { name: 'Créer l’expédition' }).click();
  await expect(pro.getByText('Expédition créée.')).toBeVisible();
  await pro.getByRole('checkbox', { name: /Ajouter le colis KZ-P-/ }).check();
  await pro.getByRole('button', { name: 'Ajouter à l’expédition' }).click();
  await expect(pro.getByText('Colis ajoutés à l’expédition.')).toBeVisible();
  await pro
    .getByLabel('Étape pour toute l’expédition')
    .selectOption({ label: 'Expédié vers la RDC' });
  await pro.getByRole('button', { name: 'Enregistrer l’étape' }).click();
  await expect(pro.getByText('Étape enregistrée pour tous les colis.')).toBeVisible();
  await expect(pro.getByRole('dialog').getByText('En route')).toBeVisible();
  await shot(pro, '11-pro-expedition');
  await pro.keyboard.press('Escape');
  await shot(pro, '11b-pro-expeditions-liste');

  await client.reload();
  await expect(client.getByText('En transport').first()).toBeVisible();

  // --- Écran 06 : le client suit SES articles ; le colis partagé ne révèle pas l'autre client ---
  await expect(client.getByRole('heading', { name: 'Suivi de mes colis' })).toBeVisible();
  await expect(client.getByText('Expédié vers la RDC').first()).toBeVisible();
  await expect(client.getByText('Reçu à l’entrepôt d’origine')).toBeVisible();
  await expect(client.getByText('Chaussures de sécurité')).toHaveCount(0);
  await expect(client.getByText('Patrick', { exact: false })).toHaveCount(0);
  await shot(client, '12-client-suivi-colis');

  // --- Code de remise (D-2) : le client le voit ; le commissionnaire le saisit sans le connaître ---
  await expect(client.getByRole('heading', { name: 'Code de remise' })).toBeVisible();
  const code = (await client.locator('p[aria-label^="Code de remise"]').textContent())!.trim();
  expect(code).toMatch(/^\d{4}$/);
  const orderId = client.url().match(/commandes\/([0-9a-f-]{36})/)![1];
  await pro.goto(`/pro/commandes/${orderId}`);
  await expect(pro.getByText(code, { exact: true })).toHaveCount(0);
  await pro.getByLabel('Code donné par le client').fill(code);
  await pro.getByRole('button', { name: 'Vérifier le code' }).click();
  await expect(pro.getByText(/Remise confirmée par le code du client/)).toBeVisible();
  await shot(pro, '12b-pro-remise-confirmee');
  await client.reload();
  await expect(client.getByText(/Remise confirmée par votre code/)).toBeVisible();

  // --- Notifications du client : chaque étape importante, sans rien demander ---
  await client.getByRole('link', { name: /^Notifications/ }).click();
  await expect(client.getByRole('button', { name: /Colis expédié/ })).toBeVisible();
  await shot(client, '13-client-notifications');
  await expect(client.getByRole('button', { name: /Paiement confirmé/ })).toBeVisible();
  await client.getByRole('button', { name: 'Tout marquer comme lu' }).click();
  await expect(client.getByRole('button', { name: /^Non lue/ })).toHaveCount(0);

  // --- Export Excel des colis ---
  await pro.getByRole('link', { name: 'Colis', exact: true }).click();
  const download = pro.waitForEvent('download');
  await pro.getByRole('button', { name: 'Exporter les colis (Excel)' }).click();
  expect((await download).suggestedFilename()).toMatch(/^konzia-colis-\d{4}-\d{2}-\d{2}\.csv$/);

  // --- Devis, rapports (propriétaire), mes colis et aide (client) ---
  await pro.getByRole('link', { name: 'Devis', exact: true }).click();
  await pro.getByRole('tab', { name: /Acceptés/ }).click();
  await expect(pro.getByRole('button', { name: /Ruth/ }).first()).toBeVisible();
  await shot(pro, '19-pro-devis');
  await pro.getByRole('link', { name: 'Rapports', exact: true }).click();
  await expect(pro.getByRole('heading', { name: 'Clients les plus actifs' })).toBeVisible();
  await expect(pro.getByText('Créées', { exact: true })).toBeVisible();
  await shot(pro, '20-pro-rapports');
  await client.goto('/colis');
  await expect(client.getByRole('heading', { name: 'Mes colis' })).toBeVisible();
  await expect(client.getByText(/^KZ-P-/).first()).toBeVisible();
  await expect(client.getByText('Chaussures de sécurité')).toHaveCount(0);
  await shot(client, '21-client-mes-colis');
  await client.goto('/aide');
  await client.getByText('À quoi sert le code de remise ?').click();
  await expect(client.getByText(/seulement quand vous recevez vos articles/)).toBeVisible();
});
