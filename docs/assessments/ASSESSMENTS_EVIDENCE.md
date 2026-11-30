# FinCore — 15 Mandatory Assessments Evidence & Design Index

Every assessment below is implemented, automated-tested, and verifiable from this repository.

| # | Assessment | Primary Implementation | Automated Tests | Design & Trade-off Notes |
|---|---|---|---|---|
| 01 | Financial Customer Frontend | `apps/web/src/app/**`, `apps/web/src/components/**` | `apps/web/src/__tests__/login.test.tsx`, `apps/web/e2e/fincore.spec.ts` | Next.js App Router + TanStack Query + Zod + Tailwind CSS; persistent simulated-funds banner; loading/empty/error states |
| 02 | Financial REST APIs | `services/api/src/modules/*/*.routes.ts` | `services/api/tests/fincore.test.ts` | Versioned `/api/v1/*` routes, Zod validation, uniform `{ success, data, error, meta }` envelope |
| 03 | Double-Entry Ledger Database | `services/api/src/db/migrations/001_init.sql`, `002_ledger_triggers.sql`, `ledger.service.ts` | `services/api/tests/fincore.test.ts` | `NUMERIC(19,4)`, immutable `ledger_entries` & `audit_logs` triggers, deferred balanced-tx constraint trigger |
| 04 | Financial Identity & Auth | `services/api/src/modules/auth/*`, `services/api/src/middleware/auth.ts` | `services/api/tests/fincore.test.ts` | `scrypt` salted hashes, JWT + DB-revokable sessions, refresh rotation, MFA TOTP simulation, 5 RBAC roles, PIN confirmation, recent reauth |
| 05 | Python Financial Calculations | `services/analytics/app/calculations.py`, `benchmark.py` | `services/analytics/tests/test_calculations.py` | Strict `Decimal` + `ROUND_HALF_EVEN`, float rejection in Pydantic validators, fee tiers, interest, statements, batch reconciliation |
| 06 | FastAPI Risk Analytics | `services/analytics/app/risk.py`, `main.py` | `services/analytics/tests/test_risk_api.py` | Velocity, amount spike, structuring proximity, off-hours rules; explicit operational decision-support disclaimer |
| 07 | Transfer Consistency Engine | `services/api/src/modules/transfers/transfers.service.ts` | `services/api/tests/fincore.test.ts` | Deterministic UUID-ordered `FOR UPDATE` locking + optimistic `version` counter + `idempotency_keys` + explicit state transitions |
| 08 | Payment & Notification Integrations | `services/api/src/modules/payments/*`, `notifications.service.ts` | `services/api/tests/fincore.test.ts` | `SimulatedPay` sandbox, HMAC-SHA256 + timestamp replay validation, `provider_events` deduplication, email/SMS sandbox outbox |
| 09 | Containerized Financial Stack | `docker-compose.yml`, `docker-compose.staging.yml`, `docker-compose.prod.yml`, `*/Dockerfile` | CI YAML validation | Multi-stage non-root Dockerfiles, private `fincore-internal` network, persistent volumes, read-only analytics container |
| 10 | Git & Change Governance | `.github/CODEOWNERS`, `.github/pull_request_template.md`, `CONTRIBUTING.md`, `docs/governance/GIT_GOVERNANCE.md` | Git history & tags | Protected ledger/migration paths, semantic commits, release tags, documented hotfix branch workflow |
| 11 | Secure Financial CI/CD | `.github/workflows/ci.yml`, `security.yml`, `cd-deploy.yml` | GitHub Actions | Lint, typecheck, Supertest, pytest, RTL, Playwright, secret scan, npm audit, Trivy scan, staged approvals, rollback |
| 12 | Ledger & Payment Testing | `services/api/tests/fincore.test.ts`, `services/analytics/tests/*` | `vitest`, `pytest`, `playwright` | Tests insufficient funds, idempotency replay/conflict, 8-way race condition, reversals, webhook replay, rounding, failed settlement |
| 13 | Financial API Contracts | `docs/api/openapi.yaml`, `docs/api/API_CONTRACTS.md`, `docs/postman/FinCore.postman_collection.json` | Swagger UI `/api/docs` | Full OpenAPI 3.1 spec, error code matrix, webhook HMAC contract, CSV export spec |
| 14 | Secure Deployment & Recovery | `deploy/nginx/fincore.conf`, `deploy/env/*`, `deploy/scripts/backup.*`, `restore-drill.*`, `docs/deployment/DEPLOYMENT_AND_RECOVERY.md` | Verified local backup & restore drill | HTTPS TLS proxy, private DB/Redis, AES-256 encrypted backups + SHA-256 verification restore drill |
| 15 | Financial Incident Simulation | `scripts/incident_drill.ts`, `docs/incidents/INCIDENT_SIMULATION_REPORT.md` | `npx tsx scripts/incident_drill.ts` | Reproduces duplicate webhook, mismatch settlement, unbalanced write block, analytics timeout, and velocity alert |

## Mocked / Sandbox Components (Explicit Disclosure)
1. **SimulatedPay Provider**: Virtual payment-intent sandbox; no real payment processor or card credentials.
2. **Email/SMS Sandbox Outbox**: Persists notification messages in `notifications` table for UI inspection instead of sending real emails/SMS.
3. **MFA TOTP Simulation**: Supports live HMAC-based 6-digit TOTP codes plus deterministic sandbox code `654321` when `APP_ENV !== 'production'`.
4. **Local Embedded PostgreSQL & Queue Mode**: When running outside Docker without standalone PostgreSQL/Redis, `DB_DRIVER=pglite` executes real PostgreSQL 16/17 WASM (`@electric-sql/pglite`) with full PL/pgSQL triggers and transactions, and `REDIS_MODE=memory` uses an in-process retry queue with PostgreSQL `failed_jobs` dead-letter persistence.
