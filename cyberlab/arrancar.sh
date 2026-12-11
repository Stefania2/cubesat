#!/usr/bin/env bash
# Arranca el STRaND-1 Cybersecurity Lab: API en :8100 y panel en :5180.
# Necesita PostgreSQL local con la base `cyberlab` (ver README.md).
set -euo pipefail
cd "$(dirname "$0")"
PY="$(cd ../.. && pwd)/strand_api/bin/python"   # venv del backend de la plataforma
NODE_BIN="$HOME/.local/opt/node/bin"
[ -d "$NODE_BIN" ] && export PATH="$NODE_BIN:$PATH"

# Si ya hay otra copia corriendo, avisar en vez de fallar a medias.
for puerto in 8100 5180; do
  if ss -ltn 2>/dev/null | grep -q ":$puerto "; then
    echo "El puerto $puerto ya está en uso: el laboratorio probablemente ya está corriendo."
    echo "Ábrelo en http://localhost:5180 o detén la otra copia (Ctrl+C en su terminal) y vuelve a arrancar."
    exit 1
  fi
done

[ -d frontend/node_modules ] || (cd frontend && npm install)

(cd backend && exec "$PY" -m uvicorn app.main:app --host 127.0.0.1 --port 8100) &
API=$!
trap 'kill $API 2>/dev/null' EXIT
cd frontend && npm run dev
