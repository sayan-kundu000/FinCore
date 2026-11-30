# Secure Deployment & Recovery Guide (Assessment 14)

## 1. Environment Separation
- `local`: Uses `.env` (from `.env.example`), embedded `@electric-sql/pglite` or local PostgreSQL, sandbox notifications, and non-production MFA helper hint.
- `staging`: Uses `docker-compose.yml` + `docker-compose.staging.yml`, PostgreSQL 16 + Redis 7 on `fincore-internal` network (zero public DB ports), strict `APP_ENV=staging` secret guard.
- `production`: Uses `docker-compose.yml` + `docker-compose.prod.yml` behind Nginx TLS 1.2/1.3 reverse proxy (`deploy/nginx/fincore.conf`), HSTS, rate limiting, and non-root containers.

## 2. Network Isolation & Database Hardening
- PostgreSQL (`5432`) and Redis (`6379`) bind ONLY to Docker network `fincore-internal` (`internal: true`).
- Only Nginx (`80`/`443`) sits exposed to external ingress.
- FastAPI runs with `read_only: true` root filesystem and internal service token authentication.

## 3. Encrypted Backup & Restore Verification Drill
Run on Windows:
```powershell
powershell -ExecutionPolicy Bypass -File .\deploy\scripts\backup.ps1
powershell -ExecutionPolicy Bypass -File .\deploy\scripts\restore-drill.ps1
```
Run on Linux/Staging:
```bash
./deploy/scripts/backup.sh
./deploy/scripts/restore-drill.sh ./backups/fincore-backup-<timestamp>.sql.gz.enc
```
The drill validates SHA-256 integrity, decrypts AES-256 backup archives, restores schema migrations/data to a verification directory, and confirms ledger integrity before cleanup.
