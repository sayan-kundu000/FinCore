# Git and Change Governance (Assessment 10)

## Branch Strategy & Protection
- `main`: Protected production branch. Direct force-push and unreviewed commits prohibited in team deployments.
- `staging`: Pre-production integration branch validated automatically by `.github/workflows/ci.yml`.
- `feat/<scope>` / `fix/<scope>` / `hotfix/<ticket>`: Short-lived feature and patch branches.

## CODEOWNERS Review Gates
`.github/CODEOWNERS` enforces specialist approval before merging any change to:
- Database migrations (`services/api/src/db/migrations/`)
- Double-entry ledger & consistency engine (`services/api/src/modules/ledger/`, `services/api/src/modules/transfers/`)
- Python `Decimal` calculation formulas (`services/analytics/app/calculations.py`)
- Auth/RBAC and CI/CD security pipelines (`.github/workflows/`, `deploy/`)

## Semantic Commits & Release Tags
All commits follow Conventional Commits (`feat:`, `fix:`, `hotfix:`, `docs:`, `test:`, `ci:`, `chore:`).
Releases are tagged sequentially (`v1.0.0`, `v1.0.1`).

## Safe Hotfix Workflow Demonstration
1. Cut branch `hotfix/rounding-guard` from release tag `v1.0.0`.
2. Add a failing regression test proving the edge case.
3. Apply minimal targeted patch + pass full CI (`ci.yml` + `security.yml`).
4. Merge via reviewed pull request back into `main` (and `staging`), then tag `v1.0.1`.
