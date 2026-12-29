#!/usr/bin/env bash
# Prépare les fichiers de secrets du serveur, une seule fois, en tant que « deploy » :
#   bash init-env.sh
# Crée /opt/konzia/edge.env, production.env et staging.env (chmod 600). Les mots de passe internes
# et les clés sont générés ici ; seules les informations des comptes externes sont demandées
# (domaine, Brevo, Cloudflare R2, clé publique des sauvegardes, Neon si choisi).
# Chaque réponse peut aussi venir d'une variable d'environnement du même nom (mode sans questions).
# Ne remplace jamais un fichier existant, sauf avec FORCE=1 : ses secrets seraient perdus.
set -euo pipefail

home="${KONZIA_HOME:-/opt/konzia}"
umask 077

die() { echo "✗ $*" >&2; exit 1; }

# ask NOM "Question" [défaut] [secret] : garde la variable si elle est déjà définie (même vide).
ask() {
  local name="$1" question="$2" default="${3:-}" secret="${4:-}" value
  if [ -n "${!name+x}" ]; then return; fi
  [ -t 0 ] || die "$name manquant (aucun terminal pour poser la question)."
  if [ -n "$secret" ]; then
    read -rsp "$question : " value
    echo
  else
    read -rp "$question${default:+ [$default]} : " value
  fi
  printf -v "$name" '%s' "${value:-$default}"
}

hex() { openssl rand -hex "$1"; }
key32() { openssl rand -base64 32; }
# Encodage d'URL (l'identifiant SMTP Brevo contient un « @ »).
urlencode() {
  local s="$1" out="" c i
  for ((i = 0; i < ${#s}; i++)); do
    c="${s:i:1}"
    case "$c" in [a-zA-Z0-9.~_-]) out+="$c" ;; *) printf -v c '%%%02X' "'$c"; out+="$c" ;; esac
  done
  printf '%s' "$out"
}
# Adresse Neon du propriétaire → même base avec le rôle applicatif konzia_app.
app_url_from() {
  printf '%s' "$1" | sed -E "s#^(postgres(ql)?://)[^@]*@#\1konzia_app:$2@#"
}
check_neon() {
  [[ "$1" =~ ^postgres(ql)?://[^@]+@[^/]+/.+ ]] || die "$2 : ce n'est pas une adresse postgresql://…"
  [[ "$1" != *-pooler* ]] || die "$2 : prenez la connexion DIRECTE (sans « -pooler »)."
}

command -v openssl >/dev/null || die "openssl est requis."
mkdir -p "$home"
for f in edge.env production.env staging.env; do
  if [ -e "$home/$f" ] && [ "${FORCE:-0}" != "1" ]; then
    die "$home/$f existe déjà : rien n'est remplacé (FORCE=1 pour l'écraser, ses secrets seraient perdus)."
  fi
done

echo "Konzia : préparation des secrets du serveur (Entrée = valeur proposée entre crochets)."
echo
ask DOMAIN "Nom de domaine (ex. konzia.app)"
[[ "$DOMAIN" =~ ^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$ ]] ||
  die "Domaine invalide : $DOMAIN (sans https:// ni « app. »)."
ask ACME_EMAIL "Votre e-mail (avertissements des certificats HTTPS)"
[[ "$ACME_EMAIL" == *@*.* ]] || die "E-mail invalide : $ACME_EMAIL"
ask STAGING_PASSWORD "Mot de passe d'accès au staging (vide = généré)" "" secret
staging_generated=""
if [ -z "$STAGING_PASSWORD" ]; then
  STAGING_PASSWORD="$(hex 9)"
  staging_generated=1
fi

ask DB_MODE "Base de données : « local » (sur ce serveur) ou « neon »" "local"
case "$DB_MODE" in
  local) ;;
  neon)
    ask NEON_PRODUCTION_URL "Neon, projet production : chaîne de connexion directe" "" secret
    check_neon "$NEON_PRODUCTION_URL" "Neon production"
    ask NEON_STAGING_URL "Neon, projet staging : chaîne de connexion directe" "" secret
    check_neon "$NEON_STAGING_URL" "Neon staging"
    [ "$NEON_STAGING_URL" != "$NEON_PRODUCTION_URL" ] ||
      die "Staging et production doivent être deux projets Neon distincts."
    ;;
  *) die "Réponse attendue : local ou neon." ;;
esac

ask SMTP_LOGIN "Brevo : identifiant SMTP (Paramètres → SMTP & API)"
ask SMTP_KEY "Brevo : clé SMTP" "" secret
ask EMAIL_FROM "Adresse d'expédition des e-mails" "Konzia <no-reply@${DOMAIN}>"

ask R2_ACCOUNT_ID "Cloudflare R2 : identifiant du compte (Account ID)"
[[ "$R2_ACCOUNT_ID" =~ ^[a-f0-9]{32}$ ]] || die "Account ID R2 invalide (32 caractères hexadécimaux)."
ask R2_FILES_KEY_ID "R2, jeton du seau konzia-files : Access Key ID"
ask R2_FILES_SECRET "R2, jeton du seau konzia-files : Secret Access Key" "" secret
ask R2_BACKUP_KEY_ID "R2, jeton du seau konzia-backups : Access Key ID"
ask R2_BACKUP_SECRET "R2, jeton du seau konzia-backups : Secret Access Key" "" secret

ask BACKUP_AGE_RECIPIENT "Clé PUBLIQUE age des sauvegardes (ligne « public key: age1… »)"
[[ "$BACKUP_AGE_RECIPIENT" =~ ^age1[0-9a-z]{58}$ ]] ||
  die "Clé publique age invalide : elle commence par age1 (jamais la clé privée AGE-SECRET-KEY…)."
ask SENTRY_DSN "Sentry DSN (facultatif, Entrée pour passer)" ""
ask GHCR_OWNER "Propriétaire GitHub des images" "nexus-max86"

# Empreinte du mot de passe staging pour Caddy (Docker est installé par harden.sh).
if [ -z "${STAGING_PASSWORD_HASH:-}" ]; then
  command -v docker >/dev/null || die "Docker est requis pour chiffrer le mot de passe du staging."
  STAGING_PASSWORD_HASH="$(docker run --rm caddy:2.10.2 caddy hash-password --plaintext "$STAGING_PASSWORD")"
fi

smtp_url="smtps://$(urlencode "$SMTP_LOGIN"):$(urlencode "$SMTP_KEY")@smtp-relay.brevo.com:465"
s3_endpoint="https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com"

cat > "$home/edge.env" <<EOF
# Généré par init-env.sh le $(date -u +%F). Frontal HTTPS partagé par production et staging.
KONZIA_DOMAIN=${DOMAIN}
ACME_EMAIL=${ACME_EMAIL}
STAGING_USER=pilote
STAGING_PASSWORD_HASH='${STAGING_PASSWORD_HASH}'
EOF

# write_env <environnement> <sous-domaine> <adresse Neon du propriétaire ou vide>
write_env() {
  local env="$1" sub="$2" neon="$3" app_pw files_key db
  app_pw="$(hex 24)"
  files_key="$(key32)"
  if [ -n "$neon" ]; then
    db="COMPOSE_PROFILES=
DATABASE_URL=${neon}
APP_DATABASE_URL=$(app_url_from "$neon" "$app_pw")"
  else
    db="COMPOSE_PROFILES=local-db
POSTGRES_PASSWORD=$(hex 24)"
  fi
  cat > "$home/$env.env" <<EOF
# Généré par init-env.sh le $(date -u +%F). Ne jamais copier ce fichier dans le dépôt.
GHCR_OWNER=${GHCR_OWNER}
APP_URL=https://${sub}.${DOMAIN}

APP_DB_PASSWORD=${app_pw}
${db}

HASH_SALT=$(hex 32)
FILES_ENCRYPTION_KEY=${files_key}

EMAIL_TRANSPORT=smtp
SMTP_URL=${smtp_url}
EMAIL_FROM=${EMAIL_FROM}

FILE_STORAGE=s3
S3_ENDPOINT=${s3_endpoint}
S3_BUCKET=konzia-files
S3_ACCESS_KEY_ID=${R2_FILES_KEY_ID}
S3_SECRET_ACCESS_KEY=${R2_FILES_SECRET}

SENTRY_DSN=${SENTRY_DSN}
SENTRY_ENVIRONMENT=${env}

WHATSAPP_TRANSPORT=disabled

BACKUP_AGE_RECIPIENT=${BACKUP_AGE_RECIPIENT}
BACKUP_REMOTE=r2:konzia-backups
BACKUP_S3_ACCESS_KEY_ID=${R2_BACKUP_KEY_ID}
BACKUP_S3_SECRET_ACCESS_KEY=${R2_BACKUP_SECRET}
BACKUP_RETENTION_DAYS=30
BACKUP_TIME=0015
EOF
  printf '%s' "$files_key"
}

prod_key="$(write_env production app "${NEON_PRODUCTION_URL:-}")"
stag_key="$(write_env staging staging "${NEON_STAGING_URL:-}")"
chmod 600 "$home/edge.env" "$home/production.env" "$home/staging.env"

echo
echo "✓ Fichiers créés (lisibles par vous seul) :"
echo "    $home/edge.env"
echo "    $home/production.env   → https://app.${DOMAIN}"
echo "    $home/staging.env      → https://staging.${DOMAIN}"
echo
echo "À GARDER HORS DU SERVEUR (gestionnaire de mots de passe), sinon les fichiers déjà"
echo "stockés (RCCM, preuves de paiement) deviennent illisibles :"
echo "    FILES_ENCRYPTION_KEY production : ${prod_key}"
echo "    FILES_ENCRYPTION_KEY staging    : ${stag_key}"
if [ -n "$staging_generated" ]; then
  echo "Accès au staging : utilisateur « pilote », mot de passe ${STAGING_PASSWORD}"
fi
echo
echo "Suite : secrets GitHub (guide, § 5), puis premier déploiement. Le frontal HTTPS démarre"
echo "tout seul au premier déploiement."
