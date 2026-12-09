#!/bin/sh
# Démarrage de l'API Express en développement dans Docker (service « api » de docker-compose.yml).
# - dépendances installées dans le conteneur (binaires Linux), réinstallées si package-lock.json change ;
# - schéma Prisma appliqué à la base Docker, données de démonstration créées si la base est vide ;
# - rechargement automatique par polling (les événements de fichiers Windows n'arrivent pas dans Docker).
set -e
cd /app

LOCK_HASH=$(sha1sum package-lock.json | cut -d' ' -f1)
if [ ! -f node_modules/.lock-hash ] || [ "$(cat node_modules/.lock-hash)" != "$LOCK_HASH" ]; then
  echo "[api] Installation des dépendances…"
  # Jusqu'à 3 tentatives : les coupures réseau pendant le téléchargement sont fréquentes
  for TRY in 1 2 3; do
    npm ci --no-audit --no-fund --fetch-retries=5 --fetch-retry-mintimeout=20000 --fetch-retry-maxtimeout=120000 && break
    [ "$TRY" = 3 ] && exit 1
    echo "[api] Échec du téléchargement, nouvelle tentative ($TRY/3)…"
    sleep 5
  done
  echo "$LOCK_HASH" > node_modules/.lock-hash
fi

npx prisma generate
npx prisma db push --skip-generate

# Comptes de démonstration uniquement sur une base vide (le seed efface toutes les tables)
PROFILES=$(node -e '
const { PrismaClient } = require("@prisma/client");
const db = new PrismaClient();
db.profile.count().then((n) => { console.log(n); return db.$disconnect(); }).catch(() => { console.log(-1); process.exit(0); });
')
if [ "$PROFILES" = "0" ]; then
  echo "[api] Base vide : création des comptes de démonstration (mot de passe password123)."
  npx prisma db seed
fi
NODE_PATH=/app/node_modules node /docker/dev-admin.js

exec npx ts-node-dev --respawn --transpile-only --poll --interval 1000 src/index.ts
