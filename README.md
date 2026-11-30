# FinCore — Digital Wallet, Double-Entry Ledger & Payment Processing Platform

> **SIMULATED ENVIRONMENT NOTICE**: FinCore is an educational FinTech engineering platform using synthetic customer data, simulated virtual balances, and sandbox payment/notification adapters. **No real funds, card numbers, or banking credentials may be used.**

## Architecture Overview
- **Frontend (`apps/web`)**: Next.js 14 App Router, React, TypeScript, Tailwind CSS, TanStack Query, Zod (`http://localhost:3000`).
- **Core Business API & Worker (`services/api`)**: Node.js 22, Express.js, TypeScript, Zod, JWT + revocable sessions, RBAC across 5 roles (`customer`, `support_agent`, `operations_analyst`, `finance_admin`, `platform_admin`), immutable double-entry ledger engine, BullMQ/Redis + Postgres DLQ (`http://localhost:4000`, Swagger UI at `http://localhost:4000/api/docs`).
- **Financial Calculations & Risk Analytics (`services/analytics`)**: Python 3, FastAPI, Pydantic v2 (`Decimal` arithmetic with `ROUND_HALF_EVEN`, fee/interest/statement/reconciliation math, synthetic risk scoring with operational decision-support disclaimer) (`http://127.0.0.1:8000/docs`).
- **System of Record (`PostgreSQL`)**: `NUMERIC(19, 4)` schema with PL/pgSQL immutability triggers (`ledger_entries`, `audit_logs`) and `DEFERRABLE INITIALLY DEFERRED` double-entry balance trigger. Supports standalone PostgreSQL 16 (Docker/Prod) and zero-setup embedded PostgreSQL (`@electric-sql/pglite`) for local Windows runs.

## Documentation & Submission Artifacts
- [Master 37-Page Technical Documentation PDF](docs/FinCore_Complete_Documentation_37_Pages.pdf)
- [Architecture, ER & Data-Flow Diagrams](docs/diagrams/ARCHITECTURE_AND_ER.md)
- [OpenAPI 3.1 Spec](docs/api/openapi.yaml) · [API Contract Guide](docs/api/API_CONTRACTS.md) · [Postman Collection](docs/postman/FinCore.postman_collection.json)
- [15 Mandatory Assessments Evidence](docs/assessments/ASSESSMENTS_EVIDENCE.md)
- [Git Governance & Hotfix Workflow](docs/governance/GIT_GOVERNANCE.md)
- [Deployment, TLS & Backup/Restore Drills](docs/deployment/DEPLOYMENT_AND_RECOVERY.md)
- [Incident Simulation Report](docs/incidents/INCIDENT_SIMULATION_REPORT.md)

## Quick Start (Local Windows / macOS / Linux)

1. **Configure Environment**
   ```bash
   cp .env.example .env
   ```
2. **Install Node & Python Dependencies**
   ```bash
   npm install
   uv venv services/analytics/.venv
   uv pip install --python services/analytics/.venv/Scripts/python.exe -r services/analytics/requirements.txt
   ```
3. **Run Services**
   - FastAPI Analytics (`:8000`):
     `PYTHONPATH=services/analytics services/analytics/.venv/Scripts/uvicorn.exe app.main:app --port 8000`
   - Express API (`:4000`, auto-runs migrations & synthetic seed):
     `npm --workspace=services/api run start`
   - Next.js Frontend (`:3000`):
     `npm --workspace=apps/web run dev`

4. **Demo Credentials (Synthetic Sandbox)**
   - Password for all seeded accounts: `FinCoreDemo!2026` | High-value transfer PIN: `1234` | Sandbox MFA code: `654321`
   - `alice@fincore.sim` (`customer`), `bob@fincore.sim` (`customer`), `support@fincore.sim` (`support_agent`), `ops@fincore.sim` (`operations_analyst`), `finance@fincore.sim` (`finance_admin`), `admin@fincore.sim` (`platform_admin`).

## Verification & Automated Tests
```bash
npm --workspace=services/api run lint
npm --workspace=services/api run test
npm --workspace=apps/web run lint
npm --workspace=apps/web run test
PYTHONPATH=services/analytics services/analytics/.venv/Scripts/python.exe -m pytest services/analytics/tests -v
npx tsx scripts/capstone_challenge.ts
npx tsx scripts/incident_drill.ts
```

## Containerized Stack (Docker Compose)
```bash
docker compose -f docker-compose.yml up -d --build
```
For staging/production TLS behind Nginx, add `-f docker-compose.staging.yml` or `-f docker-compose.prod.yml`.
