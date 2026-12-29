# Décisions d'architecture Konzia

Ne figurent ici que les décisions difficiles à défaire, surprenantes sans contexte, et résultant d'un vrai compromis.

## D1 — Isolation multi-tenant par Row-Level Security PostgreSQL, en plus des gardes serveur (20/11/2026)

- **Contexte** : la fuite de données entre commissionnaires concurrents est le risque n°1 (cahier §9.4, §15).
- **Décision** : chaque requête fixe `app.user_id` / `app.org_id` dans une transaction ; l'application se connecte avec un rôle sans `BYPASSRLS`.
- **Coût accepté** : chaque requête Prisma passe par une transaction ; les politiques SQL doivent être écrites et testées pour chaque table.
- **Alternative écartée** : filtrage applicatif seul (un oubli de `where` suffit à fuir).

## D2 — Sessions opaques en base plutôt que JWT (20/11/2026)

- **Décision** : cookie `HttpOnly` portant un jeton aléatoire ; hachage stocké en base.
- **Pourquoi** : révocation immédiate (« déconnecter tous les appareils », suspension d'un commissionnaire) ; une seule origine, donc pas besoin de jetons portables.

## D3 — Montants en entiers + devise ; taux figé dans chaque version de devis (20/11/2026)

- **Pourquoi** : pas d'erreurs d'arrondi ; un devis reste vérifiable même si le taux change (cahier §7.17).

## D4 — Client géré sans compte (20/11/2026)

- **Contexte** : les pilotes travaillent sur WhatsApp ; leurs clients n'auront pas tous un compte.
- **Décision** : `managed_customers` appartient à une organisation ; les demandes, commandes et paiements référencent un « client » qui est soit un utilisateur, soit un client géré. Réclamation du compte par lien d'invitation : le client géré est rattaché à l'utilisateur, l'historique est conservé.
- **Conséquence** : un même humain peut exister comme client géré chez deux commissionnaires différents ; ces fiches ne sont jamais fusionnées entre organisations (isolation).

## D5 — Application web installable (PWA) au lieu d'une application native au MVP (20/11/2026)

- **Pourquoi** : un seul code pour un développeur seul, pas de délai de publication, léger sur réseau instable.
- **Revoir si** : besoin de notifications push fiables en arrière-plan ou d'un usage hors ligne avancé après le pilote.

## D6 — Versions majeures des dépendances (20/11/2026)

- **Décision** : Next.js 15.5, NestJS 11, Prisma 6.19, TypeScript 5.9, Zod 4, Vitest 3, ESLint 9, versions exactes épinglées.
- **Pourquoi** : des versions majeures plus récentes existent (Next 16, NestJS 12, Prisma 7, TypeScript 7), mais ces lignes sont stables, encore maintenues et bien connues ; un développeur seul gagne à limiter les surprises pendant le MVP.
- **Revoir** : après le pilote, monter une dépendance majeure à la fois, CI verte à chaque étape.

## D7 — Adresse d'un client géré portée par sa fiche ; fusion à la réclamation (20/11/2026)

- **Décision** : un client géré a son adresse directement sur `org_customers` (ville, commune, adresse, repère). La table `addresses` reste strictement personnelle (RLS par utilisateur). Quand un client réclame sa fiche alors qu'il en avait déjà une chez ce commissionnaire (créée à l'inscription), la fiche d'inscription est marquée `merged` et ses références sont réaffectées à la fiche réclamée, qui porte l'historique.
- **Pourquoi** : éviter qu'un commissionnaire puisse lire ou modifier le carnet d'adresses personnel d'un client ; garder un seul dossier client par commissionnaire.
- **Coût** : chaque table qui référence `org_customer_id` doit être déclarée dans `ORG_CUSTOMER_REFERENCES`.

## D8 — Suivi client par vues filtrées ; historique rattaché à la réclamation (21/11/2026)

- **Contexte** : un colis mélange les articles de plusieurs clients (EF-84) ; la RLS par ligne ne suffit pas à masquer les autres articles ni les notes internes d'un même colis.
- **Décision** : le client ne lit le suivi qu'à travers deux vues (`customer_parcel_tracking`, `customer_parcel_events`) appartenant au propriétaire du schéma, filtrées sur `app_current_user_id()` via `org_customers.user_id`, sans colonnes de notes ni d'identité d'autres clients. Lors d'une réclamation de compte, l'historique du client géré (commandes, lignes, ajustements, paiements, colis) est rattaché à l'utilisateur par un chemin système ; les déclencheurs de paiements et d'articles de colis l'autorisent hors rôle applicatif, et seulement pour les colonnes de rattachement.
- **Coût** : toute nouvelle donnée de suivi destinée au client passe par ces vues (pas d'accès direct aux tables) ; toute table avec `customer_user_id` doit être ajoutée au rattachement (`CustomersService.linkHistory`).

## D9 — Base de données externe possible (Neon) au lancement (22/11/2026)

- **Contexte** : le lancement doit pouvoir se faire sans gérer soi-même Postgres sur le VPS ; le propriétaire choisit Neon plutôt que Supabase (offre gratuite déjà pleine). Chez Neon, le propriétaire de la base n'est pas superutilisateur.
- **Décision** : `compose.yml` accepte deux modes. Le conteneur `postgres` ne démarre qu'avec le profil `local-db`. Sinon, la base est externe, via `DATABASE_URL` et `APP_DATABASE_URL`, en connexion directe sans « pooler », car les transactions fixent le contexte RLS. Le script d'activation de `konzia_app` ne touche plus à l'attribut BYPASSRLS, interdit à un non-superutilisateur : il vérifie que le rôle n'est ni SUPERUSER ni BYPASSRLS et refuse sinon. Les sauvegardes chiffrées vers R2 sont conservées dans les deux modes.
- **Coût** :
  - la base Neon doit rester en Postgres 16, comme l'outil de sauvegarde ;
  - aucune migration ne doit exiger de superutilisateur : pas d'extension réservée, pas de `ALTER ROLE … BYPASSRLS`, pas de `FORCE ROW LEVEL SECURITY` sur le chemin système sans le vérifier.

## D10 — Décisions de l'audit et de la refonte validées par le propriétaire (24/11/2026)

- **Clôture avec solde impayé (D-1)** : autorisée seulement avec un motif écrit, gardé dans l'historique de la commande ; le client peut encore déclarer un paiement sur une commande terminée tant qu'un solde est dû.
- **Remise (D-2)** : code à 4 chiffres donné au client et saisi à la remise ; confirmation facultative dans l'application par le client (« J'ai reçu mes articles », livrée le 29/12/2026, même effet que le code). Pas de photo de remise : le code suffit comme preuve pendant le pilote.
- **Revenu (D-3)** : abonnement des commissionnaires, gratuit pendant le pilote ; pas de commission par commande.
- **Positionnement (D-7)** : Konzia reste intermédiaire et n'encaisse pas pendant le pilote et la V1.
- **Refonte UX/UI** (transformation B, `UX_AUDIT.md`, `NAVIGATION_ARCHITECTURE.md`, `DESIGN_SYSTEM.md`) :
  - icônes `lucide-react` ;
  - graphiques en SVG maison ;
  - alertes à règles, jamais présentées comme de l'IA ;
  - Market sans grille de produits tant qu'aucun catalogue officiel n'est connecté ;
  - chaque écran adapté au téléphone avant livraison.
- **Changements techniques acceptés** (ajouts seulement, sans rupture) :
  - pagination, tri et filtres côté serveur (R-9) ;
  - entrepôts et réceptions contrôlées (R-3) ;
  - tarifs publiés (R-10) ;
  - signalements (R-11) ;
  - pages publiques rendues côté serveur.
- **Dépendances** : versions correctives dans les majeures de D6 ; nodemailer passe en 10 (hors D6) pour corriger des failles, dont une injection SMTP ; corrections transitives par `pnpm.overrides`.
