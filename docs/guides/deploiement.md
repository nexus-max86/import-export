# Guide de déploiement — VPS Hostinger

Ce guide met Konzia en ligne sur le VPS Hostinger KVM 2, avec deux environnements :

- **production** : `https://app.<domaine>` (les commissionnaires et leurs clients) ;
- **staging** : `https://staging.<domaine>` (essais, protégé par mot de passe).

Tout ce qui est marqué **[Vous]** demande un accès que seul le propriétaire possède (achat, comptes, clés). Le reste est automatisé.

Temps estimé la première fois : 2 à 3 heures.

---

## 1. Avant de commencer [Vous]

| Quoi | Où | Pour |
|---|---|---|
| Nom de domaine (ex. `konzia.app`) | Hostinger ou autre registrar | Adresses `app.` et `staging.` |
| VPS KVM 2, **Ubuntu 24.04** | Hostinger | Le serveur |
| Compte **Cloudflare R2** : deux seaux privés `konzia-files` et `konzia-backups`, deux jetons d'API (un par seau) | dash.cloudflare.com → R2 | Fichiers chiffrés et sauvegardes |
| Compte **Brevo** : clé SMTP, domaine d'envoi authentifié (SPF, DKIM) | app.brevo.com | E-mails |
| Une paire de clés **age** pour les sauvegardes | votre ordinateur (voir § 4) | Chiffrer les sauvegardes |

## 2. DNS [Vous]

Chez le registrar, créez trois enregistrements **A** vers l'adresse IP du VPS :

```
<domaine>          A   <ip-du-vps>
app.<domaine>      A   <ip-du-vps>
staging.<domaine>  A   <ip-du-vps>
```

Plus ceux demandés par Brevo (SPF, DKIM, DMARC) pour que les e-mails n'arrivent pas en indésirables.

## 3. Préparer le serveur (une seule fois)

1. **[Vous]** Créez deux clés SSH sur votre ordinateur :
   ```bash
   ssh-keygen -t ed25519 -f ~/.ssh/konzia_admin -C "vous"
   ssh-keygen -t ed25519 -f ~/.ssh/konzia_deploy -C "github-actions" -N ""
   ```
2. Copiez `infra/deploy/harden.sh` sur le serveur et lancez-le en root (console Hostinger ou `ssh root@<ip>`) :
   ```bash
   DEPLOY_PUBKEY="$(cat konzia_deploy.pub)" ADMIN_PUBKEY="$(cat konzia_admin.pub)" bash harden.sh
   ```
   Le script installe Docker, crée l'utilisateur `deploy` et coupe la connexion par mot de passe et en root. Il active aussi le pare-feu (22, 80, 443), fail2ban, les mises à jour de sécurité automatiques et une mémoire d'échange de 2 Go.
3. **Avant de fermer la session root**, testez dans un autre terminal : `ssh -i ~/.ssh/konzia_admin deploy@<ip>`.

## 4. Secrets sur le serveur [Vous]

1. Clé des sauvegardes, **sur votre ordinateur** :
   ```bash
   age-keygen -o konzia-backup.key     # clé PRIVÉE : gardez-la hors du serveur (gestionnaire de mots de passe + clé USB)
   ```
   La ligne `# public key: age1…` est la clé **publique**, qui va sur le serveur.
2. Copiez `infra/deploy/init-env.sh` sur le serveur, comme `harden.sh`, puis lancez-le en tant que `deploy` :
   ```bash
   bash init-env.sh
   ```
   Le script pose ses questions une par une :
   - le domaine et votre e-mail (avertissements des certificats) ;
   - le mot de passe d'accès au staging (vide : il en génère un) ;
   - la base : `local` (conteneur sur le serveur) ou `neon` (§ 4 bis), avec les deux chaînes de connexion Neon ;
   - Brevo : l'identifiant et la clé SMTP ;
   - Cloudflare R2 : l'identifiant du compte, puis les deux jetons (seau des fichiers, seau des sauvegardes) ;
   - la clé **publique** age de l'étape 1 ;
   - le DSN Sentry (facultatif).

   Il génère lui-même tous les autres secrets (mots de passe de la base, `HASH_SALT`, `FILES_ENCRYPTION_KEY`), différents pour la production et le staging. Il crée `/opt/konzia/edge.env`, `production.env` et `staging.env`, lisibles par `deploy` seul, et refuse d'écraser un fichier existant. Les modèles `*.env.example` du dépôt montrent le contenu attendu ; pour changer une valeur plus tard, modifiez le fichier (`nano /opt/konzia/production.env`) puis redéployez.
3. **Copiez hors du serveur les deux `FILES_ENCRYPTION_KEY` affichées à la fin** (gestionnaire de mots de passe) : sans elles, les fichiers déjà stockés (RCCM, preuves de paiement) sont illisibles.
4. Le frontal HTTPS (Caddy) démarre tout seul au premier déploiement et obtient les certificats Let's Encrypt. Pour le relancer à la main :
   ```bash
   cd /opt/konzia && docker compose -f edge/compose.yml --env-file edge.env up -d
   ```

## 4 bis. Variante : base de données Neon

Au lieu du conteneur Postgres, la base peut être hébergée chez **Neon** (neon.tech). Neon gère la base et ses sauvegardes à instant donné. Le serveur n'exécute plus que l'API, le web, Redis et les sauvegardes.

1. **[Vous]** Sur console.neon.tech, créez un projet par environnement (`konzia-production`, `konzia-staging`) :
   - version **Postgres 16** : l'outil de sauvegarde est en version 16 et refuse une base plus récente ;
   - région la plus proche des utilisateurs : Europe, par exemple Francfort.
2. **[Vous]** Dans **Connect**, copiez la chaîne de connexion **directe**, c'est-à-dire en désactivant « Connection pooling » : son adresse ne contient pas `-pooler`. Retirez `&channel_binding=require` si Prisma la refuse.
3. Lancez `init-env.sh` (§ 4) et répondez `neon` : il demande les deux chaînes, refuse une adresse `-pooler`, et écrit lui-même `DATABASE_URL`, `APP_DATABASE_URL` (utilisateur `konzia_app`) et `COMPOSE_PROFILES=` vide.
4. Déployez normalement. `deploy.sh` voit qu'il n'y a pas de conteneur Postgres. Les migrations créent le rôle `konzia_app`, puis lui donnent la connexion après avoir vérifié qu'il ne contourne pas la RLS.

Les sauvegardes chiffrées vers R2 (§ 8) restent actives et visent la base Neon. Le mode « scale to zero » de l'offre gratuite endort la base après 5 minutes sans activité : la première requête après une pause prend environ une seconde de plus.

Vérifié avant livraison, sur un Postgres 16 vierge dont le propriétaire n'est pas superutilisateur (comme sur Neon) :
- migrations et activation de `konzia_app` réussies ;
- les 335 tests de l'API passent ;
- sauvegarde réussie et relue.

Le correctif du script d'activation vient de cet essai : un rôle non superutilisateur ne peut pas écrire `NOBYPASSRLS` dans un `ALTER ROLE`.

## 5. GitHub [Vous]

Dans le dépôt, **Settings → Environments** : créez `staging` et `production`. Pour `production`, ajoutez une approbation obligatoire (vous). Puis, dans **Secrets and variables → Actions** :

| Type | Nom | Valeur |
|---|---|---|
| Secret | `DEPLOY_HOST` | adresse IP du VPS |
| Secret | `DEPLOY_USER` | `deploy` |
| Secret | `DEPLOY_SSH_KEY` | contenu de `~/.ssh/konzia_deploy` (clé privée) |
| Secret | `DEPLOY_KNOWN_HOSTS` | résultat de `ssh-keyscan <ip-du-vps>` |
| Variable | `KONZIA_DOMAIN` | ex. `konzia.app` |
| Variable | `DEPLOY_ENABLED` | `true` (une fois le serveur prêt ; sans elle, les images sont construites mais rien n'est déployé) |

## 6. Déployer

- **Staging** : automatique à chaque fusion sur `main`. Le workflow « Déploiement » construit les images (GitHub Container Registry), les déploie, puis vérifie `https://staging.<domaine>/api/health`.
- **Production** : **Actions → Déploiement → Run workflow**, environnement `production` et tag = SHA du commit déjà validé en staging. L'approbation vous est demandée.
- **À la main**, depuis le serveur : `/opt/konzia/deploy.sh production <tag>`. Les étapes sont : images, migrations (avant l'API), redémarrage, puis contrôle de santé.

Vérification : `curl -I https://app.<domaine>/api/health` doit répondre `200`.

### Revenir à la version précédente

```bash
cat /opt/konzia/production.previous          # tag précédent
/opt/konzia/deploy.sh production <tag-précédent>
```

Les migrations de base ne reviennent jamais en arrière. Elles sont écrites pour rester compatibles avec la version précédente de l'application.

### Mise à jour de décembre 2026 (refonte de l'interface)

Rien à faire à la main : `deploy.sh` applique les migrations avant de redémarrer l'API. Six migrations s'ajoutent, toutes compatibles avec la version précédente :

| Migration | Contenu |
|---|---|
| `warehouses_receipts` | Entrepôts et contrôles des articles reçus |
| `handover_codes` | Code de remise à 4 chiffres, créé aussi pour les commandes existantes |
| `organization_rates` | Tarifs publiés des commissionnaires |
| `reviews_reports` | Avis clients et signalements |
| `handover_attempt_cap` | Blocage du code de remise après 15 erreurs |
| `perf_indexes` | Index des nouvelles listes et des rapports |
| `order_tracking_links` | Lien de suivi sans compte (R1) : un lien actif par commande, lecture publique par une seule fonction |
| `customer_receipt_confirmation` | Confirmation de réception par le client dans l'application (D-2) |

Le service web reçoit deux variables du fichier `compose.yml` : `API_ORIGIN` (réseau interne, automatique) et `APP_URL` (votre fichier d'environnement).

## 7. Premier administrateur

1. Inscrivez-vous normalement sur `https://app.<domaine>/inscription` et confirmez votre e-mail.
2. Sur le serveur :
   ```bash
   cd /opt/konzia && export KONZIA_ENV=production IMAGE_TAG=$(cat production.version) KONZIA_ENV_FILE=/opt/konzia/production.env
   docker compose -p konzia-production --env-file production.env -f compose.yml --profile tools \
     run --rm migrate node scripts/promote-admin.cjs vous@exemple.com
   ```
3. Ouvrez `https://app.<domaine>/admin` : la double authentification vous est demandée (Google Authenticator, Aegis…).

## 8. Sauvegardes

- Chaque nuit à 00:15 UTC (02:15 à Lubumbashi), le conteneur `backup` envoie vers `r2:konzia-backups/<environnement>/` une copie de la base, chiffrée avec la clé publique age. Les copies de plus de 30 jours sont supprimées.
- **Test de restauration** avant le pilote, puis **chaque mois**. Depuis votre ordinateur (ou le serveur, sans y laisser la clé) :
  ```bash
  AGE_IDENTITY_FILE=konzia-backup.key BACKUP_REMOTE=r2:konzia-backups KONZIA_ENV=production \
  PGHOST=<serveur-postgres-de-test> PGUSER=… PGPASSWORD=… PGDATABASE=postgres \
  infra/deploy/restore-test.sh
  ```
  Le script restaure la dernière sauvegarde dans une base **vide**, vérifie les migrations, les tables, la RLS et les données, puis supprime la base de test. Il doit afficher `RESTAURATION RÉUSSIE`. Notez la date et le résultat dans le tableau ci-dessous.
- Activez aussi l'**instantané hebdomadaire** du VPS dans le panneau Hostinger.
- Les fichiers (seau `konzia-files`) sont déjà hors du VPS. Activez dans R2 une règle de conservation des objets supprimés si votre offre le permet.

| Date | Environnement | Sauvegarde restaurée | Résultat | Par |
|---|---|---|---|---|
| | | | | |

## 9. Surveillance

- **Disponibilité** : une sonde gratuite (UptimeRobot) sur `https://app.<domaine>/api/health`, toutes les 5 minutes, alerte par e-mail.
- **Journaux** : `docker compose -p konzia-production logs -f api` (aucune donnée personnelle n'y est écrite).
- **Disque** : `df -h` et `docker system df` une fois par mois. Les journaux des conteneurs sont limités à 50 Mo chacun.

## 9 bis. Contrôles après chaque mise en ligne

1. `https://app.<domaine>/api/health` répond `200`.
2. Console **Admin → Santé** : base et Redis opérationnels, e-mails en **SMTP**, fichiers sur **S3/R2**, lecture réelle des liens.
3. `https://app.<domaine>/robots.txt` et `/sitemap.xml` citent le bon domaine.
4. L'accueil et l'annuaire s'affichent, et un profil de commissionnaire montre ses tarifs et ses avis.

## Recette sur la pile de production

Les parcours de bout en bout se rejouent contre n'importe quel environnement HTTPS (staging, par exemple), avec un serveur SMTP de test pour lire les e-mails :

```bash
cd apps/web
E2E_BASE_URL=https://staging.<domaine> E2E_API=https://staging.<domaine> \
E2E_MAILPIT=http://<mailpit>:8025 E2E_DATABASE_URL=postgresql://… E2E_SHOTS=./captures \
pnpm exec playwright test -c playwright.prod.config.ts
```

`E2E_SHOTS` enregistre 15 captures d'écran (visite guidée). Attention à la limite de 30 inscriptions par heure et par adresse IP : relancer trop souvent les parcours la déclenche.

## Ce qui a été vérifié avant livraison

Tout le parcours a été joué en local, avec Docker, sur des images identiques à celles de production :

- construction des quatre images ;
- frontal Caddy en HTTPS : en-têtes de sécurité, redirection depuis HTTP et depuis le domaine nu, staging protégé sauf la sonde de santé ;
- migrations, puis API et web en bonne santé ;
- inscription et connexion par HTTPS, avec un cookie `Secure` et `HttpOnly` ;
- mise à jour d'une version à la suivante, avec la version précédente enregistrée ;
- désignation de l'administrateur ;
- sauvegarde depuis le conteneur, puis restauration réussie dans une base vide sur un autre serveur ;
- rétention à 30 jours, et refus d'une mauvaise clé.

Vérifié en décembre 2026, avant la mise à jour de la refonte :

- les 37 migrations s'appliquent sur une base **vide**, avec un propriétaire **sans superutilisateur** (comme Neon), et le schéma obtenu est identique à celui du code ;
- les 373 tests de l'API passent sur cette base ;
- revue de sécurité des ajouts (RLS des nouvelles tables, fonctions à privilèges, données publiques, exports) ; deux corrections faites (code de remise borné, signalements limités).

**Pas encore éprouvé, faute d'accès :**

- le VPS réel ;
- une vraie base Neon (essai fait sur un Postgres équivalent) ;
- les certificats Let's Encrypt (en local, Caddy a utilisé son autorité interne) ;
- l'envoi réel par Brevo ;
- les seaux R2 réels ;
- le workflow GitHub de déploiement, qui demande les secrets ci-dessus.
