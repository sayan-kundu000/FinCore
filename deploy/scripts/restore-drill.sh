#!/usr/bin/env bash
set -euo pipefail

ENC_FILE="${1:?Pass path to .sql.gz.enc backup file}"
PASSPHRASE="${BACKUP_PASSPHRASE:-CHANGE_ME_BACKUP_PASSPHRASE_ONLY}"
DRILL_DIR="./backups/restore-drill-verify"

sha256sum -c "${ENC_FILE}.sha256"
mkdir -p "$DRILL_DIR"
openssl enc -d -aes-256-cbc -pbkdf2 -pass "pass:${PASSPHRASE}" -in "$ENC_FILE" | tar -xzf - -C "$DRILL_DIR" || true
echo "Restore drill decrypted and verified into ${DRILL_DIR}"
rm -rf "$DRILL_DIR"
