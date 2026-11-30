# Contributing & Change Governance (FinCore)

This repository follows strict financial engineering change governance (Assessment 10):

1. **Protected Branches & Review Gates**:
   - `main` requires passing CI (`ci.yml`), security scans (`security.yml`), and `CODEOWNERS` approval for changes to `/services/api/src/db/migrations/`, `/services/api/src/modules/ledger/`, `/services/api/src/modules/transfers/`, and `/services/analytics/app/calculations.py`.
2. **Semantic Commits**:
   - Use Conventional Commits: `feat:`, `fix:`, `hotfix:`, `docs:`, `test:`, `chore:`, `ci:`, `refactor:`.
3. **Database Migrations**:
   - Migrations are strictly append-only (`001_init.sql`, `002_ledger_triggers.sql`, ...). Never mutate an already-applied migration.
4. **Hotfix Workflow**:
   - Branch from release tag (`git checkout -b hotfix/<issue> v1.0.0`), add a regression test proving the defect and fix, merge via PR back into `main`, and tag the patch release (`v1.0.1`).
5. **Security**:
   - Never commit `.env` files, real secrets, tokens, or real banking/personal data. Use `.env.example` placeholders and synthetic test fixtures only.
