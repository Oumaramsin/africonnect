#!/bin/sh
# Démarrage du site Next.js en développement dans Docker (service « web » de docker-compose.yml).
# Bundler webpack (next dev --webpack) avec surveillance des fichiers par polling
# (WATCHPACK_POLLING) : le rafraîchissement en direct fonctionne avec un dossier monté depuis Windows.
set -e
cd /app

LOCK_HASH=$(sha1sum package-lock.json | cut -d' ' -f1)
if [ ! -f node_modules/.lock-hash ] || [ "$(cat node_modules/.lock-hash)" != "$LOCK_HASH" ]; then
  echo "[web] Installation des dépendances…"
  # Jusqu'à 3 tentatives : les coupures réseau pendant le téléchargement sont fréquentes
  for TRY in 1 2 3; do
    npm ci --no-audit --no-fund --fetch-retries=5 --fetch-retry-mintimeout=20000 --fetch-retry-maxtimeout=120000 && break
    [ "$TRY" = 3 ] && exit 1
    echo "[web] Échec du téléchargement, nouvelle tentative ($TRY/3)…"
    sleep 5
  done
  echo "$LOCK_HASH" > node_modules/.lock-hash
fi

exec npx next dev --webpack --hostname 0.0.0.0 --port 3000
