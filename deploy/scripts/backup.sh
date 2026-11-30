#!/usr/bin/env bash
set -euo pipefail

BACKUP_DIR="${1:-./backups}"
mkdir -p "$BACKUP_DIR"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT_FILE="${BACKUP_DIR}/fincore-backup-${STAMP}.sql.gz.enc"
PASSPHRASE="${BACKUP_PASSPHRASE:-CHANGE_ME_BACKUP_PASSPHRASE_ONLY}"

if [ -n "${DATABASE_URL:-}" ] && command -v pg_dump >/dev/null 2>&1; then
  pg_dump "$DATABASE_URL" | gzip | openssl enc -aes-256-cbc -pbkdf2 -pass "pass:${PASSPHRASE}" -out "$OUT_FILE"
else
  # Local PGlite portable snapshot archive when running embedded mode
  tar -czf - ./data/fincore-pgdata ./services/api/src/db/migrations | openssl enc -aes-256-cbc -pbkdf2 -pass "pass:${PASSPHRASE}" -out "$OUT_FILE"
fi
sha256sum "$OUT_FILE" > "${OUT_FILE}.sha256"
echo "Encrypted backup created: ${OUT_FILE}"
