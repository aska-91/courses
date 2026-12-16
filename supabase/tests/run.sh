#!/usr/bin/env bash
# Exécute les tests SQL contre la base Supabase locale (npx supabase start).
# Chaque fichier s'exécute dans une transaction annulée : la base reste intacte.
set -euo pipefail
DB_URL="${SUPABASE_DB_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"
cd "$(dirname "$0")"
for f in *_test.sql; do
  echo "▶ $f"
  psql "$DB_URL" -v ON_ERROR_STOP=1 -X -q -f "$f" 2>&1 >/dev/null \
    | sed -e 's/^psql:[^:]*:[0-9]*: NOTICE:  /  /' -e 's/^NOTICE:  /  /'
  test "${PIPESTATUS[0]}" -eq 0
done
