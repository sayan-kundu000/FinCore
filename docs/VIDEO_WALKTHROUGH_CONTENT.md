# FinCore Platform — Complete Video Walkthrough Content Package

> **Simulated Environment Notice**: Every balance (`$35,000.00`, `$15,000.00`), payment intent (`SimulatedPay`), notification, and risk alert demonstrated in this walkthrough uses **synthetic virtual sandbox data only**. Never use real customer PII, real payment cards, or live bank credentials.

This document provides the **ready-to-present Video Content** (visual screens, live clicks, architecture figures, exact terminal commands, and core explanations) for a **4–6 minute technical & product demo recording** covering every assessment and the capstone challenge.

---

## Segment 1 — Problem Statement & Full-Stack Architecture (`0:00 – 0:45`)

### Screen to Show
- Start on the FinCore Landing Page: `http://localhost:3000/` (full desktop `1440×900` view).
- Show the top sandbox disclosure banner, the Hero **Live Ledger Preview** card (`Alice Morgan · Checking — $35,000.00`, `DEBITS == CREDITS`), and the 3 architecture cards below.

### Key Content to Present
- **What FinCore Solves**: Digital wallets and payment processors cannot use casual `UPDATE balance = balance - x` SQL updates or floating-point arithmetic. Overdraft races, webhook retries, and `0.1 + 0.2` IEEE-754 drift corrupt balances silently.
- **Three-Service Modular Stack**:
  1. **Frontend UI (`apps/web`, Next.js 14 App Router, Tailwind CSS, Zod, React Query)** on `http://localhost:3000`.
  2. **Core API & Ledger Worker (`services/api`, Express + TypeScript + PostgreSQL/PGlite)** on `http://localhost:4000`, Swagger UI at `http://localhost:4000/api/docs/`.
  3. **Financial Math & Risk Microservice (`services/analytics`, Python 3.14 FastAPI + `decimal.Decimal`)** on `http://127.0.0.1:8000`, Swagger at `http://127.0.0.1:8000/docs`.
- **Database Integrity**: 22 PostgreSQL tables stored with exact fixed-point `NUMERIC(19, 4)`, protected by append-only immutability triggers (`trg_ledger_entries_immutable`, `trg_audit_logs_immutable`) and a deferred double-entry balance trigger (`trg_ledger_balanced_tx`).

---

## Segment 2 — Authentication, RBAC & Multi-Role Workspace (`0:45 – 1:30`)

### Screen to Show
- Click **Launch App** -> `http://localhost:3000/login`.
- Highlight the **Synthetic Demo Role Switcher** (6 seeded personas across all 5 RBAC roles).
- Click **Launch** on **Customer Alice** (`alice@fincore.sim`, password `FinCoreDemo!2026`).
- Briefly show `/dashboard` -> then click **Switch Role** -> launch **Support Agent** (`support@fincore.sim`) to display the inline **MFA Verification Banner** (`654321`) -> verify MFA -> switch back to **Customer Alice** for banking workflows.

### Key Content to Present
- Passwords and transaction PINs (`>= $500` transfer threshold, PIN `1234`) are hashed with per-record salted `scrypt` (`crypto.ts`), paired with JWT access tokens and refresh-token revocation in `user_sessions`.
- Five server-enforced roles: `customer`, `support_agent`, `operations_analyst`, `finance_admin`, and `platform_admin`.
- Sensitive admin routes (wallet freezes, ledger reversals) also require a 5-minute `POST /auth/reauth` timestamp (`requireRecentReauth`).

---

## Segment 3 — Double-Entry Wallets, Live Top-Up & Fee Engine (`1:30 – 2:30`)

### Screen to Show
1. Open `http://localhost:3000/dashboard`:
   - Highlight the 4 top KPI cards (**Total Ledger Balance**, **Available to Spend**, **Held in Clearing**, **Ledger Invariant: BALANCED**).
   - Click **+ Add $500.00 Simulated Credit** on Alice's Checking card and watch the balance update immediately along with Debits == Credits totals.
2. Open `http://localhost:3000/wallets`:
   - Switch between **ALL / DEBIT / CREDIT** filter tabs in the **Immutable Double-Entry Ledger Lines** table to show that every single credit has a matching debit (`Treasury Funding` vs `Customer Wallet`).

### Key Content to Present
- Why row-ordered locking matters: `LedgerService` sorts account UUIDs canonically before running `SELECT ... FOR UPDATE` so concurrent opposing transfers (`Alice -> Bob` and `Bob -> Alice`) never deadlock.
- Zero float precision loss: all USD amounts stay in fixed `BigInt` (`10^4` scaling) in TypeScript and `Decimal` with `ROUND_HALF_EVEN` (banker's rounding) in Python FastAPI.
- Verified benchmark evidence (`services/analytics/app/benchmark.py`): binary float accumulation hits `0.30000000000000004` (`binary_float_drift_detected: true`), while FastAPI `Decimal` calculates exact `"0.3"` across **10,000 fee evaluations in ~126 ms**.

---

## Segment 4 — Atomic Transfers, PIN Guard & Idempotent Replay (`2:30 – 3:30`)

### Screen to Show
1. Open `http://localhost:3000/transfers`:
   - Select destination `FC-USD-10000003` (Bob Carter).
   - Enter amount `550.00` — point out the **live Estimated Fee (`$2.75`)** and **Total Wallet Debit (`$552.75`)** plus the dynamic amber **PIN >= $500 (`1234`)** alert.
   - Click **Submit Transfer** -> observe `[SETTLED]` confirmation.
   - Click **Submit Transfer** a **second time with the exact same `Idempotency-Key`** -> point out the `[IDEMPOTENT REPLAY]` response proving zero double-debit.
   - Click **New Key**, toggle **Simulate clearing failure (verifies hold release)**, submit -> observe `[FAILED]` status and confirm held funds returned cleanly to `availableBalance`.

### Key Content to Present
- Every transfer moves through explicit `ALLOWED_TRANSITIONS` (`INITIATED` -> `AUTHORIZED` -> `HELD` -> `SETTLED` or `FAILED` -> `REVERSED`), preventing duplicate credits or stuck holds.
- Client requests hash payloads with SHA-256 alongside `Idempotency-Key`; identical retries replay safely while differing payloads under the same key return `409 Conflict`.

---

## Segment 5 — SimulatedPay Intents, Signed HMAC Webhooks & Disputes (`3:30 – 4:30`)

### Screen to Show
1. Open `http://localhost:3000/payments`:
   - Step 1: Create a **$250.00** SimulatedPay Intent (`pi_sim_...`).
   - Step 2: Select it in **Signed HMAC Webhook Lab**, emit a signed `payment_intent.succeeded` webhook -> observe wallet credit.
   - Emit the **same `Webhook Event ID`** again -> observe `deduplicated=true` (zero duplicate credit).
   - Click **+$1 Mismatch** and emit with a **New ID** -> demonstrates amount-mismatch reconciliation flagging.
2. Open `http://localhost:3000/statements`:
   - Click **Generate 30-Day Statement** -> highlight **SHA-256 checksum copy chip**, `ROUND_HALF_EVEN` interest, and click **CSV** download.

---

## Segment 6 — Operations, FastAPI Risk Scoring, Reconciliation & Verification (`4:30 – 5:30`)

### Screen to Show
1. Switch to **Finance Admin** (`finance@fincore.sim`) via `/login` -> opens `http://localhost:3000/ops`:
   - Click **Reauthenticate Sensitive Session** (`5m Reauth Active` pill appears).
   - Click **Simulate Velocity Risk Alert** -> explain the 6-rule decision-support risk score and human-review disclaimer.
   - Click **Run Settlement Reconciliation** -> inspect **Matched vs Mismatch** items rendered directly below.
   - Expand **Inspect Wallets** under **Customer Directory** to demonstrate **Freeze / Activate** wallet controls (`PATCH /accounts/:id/status`) and show **Immutable Audit Trail** + **Dead-Letter Queue**.
2. Optionally flash terminal verification output (`capstone_challenge.ts`, `incident_drill.ts`, `restore-drill.ps1`, `pytest`).

### Exact Proof Commands & Measured Results
| Verification Suite | Command | Observed Result |
|---|---|---|
| Python Analytics (`Decimal` & Risk) | `pytest services/analytics/tests -v` | `11 passed` (`test_zero_day_interest_boundary` + API tests) |
| Node API Ledger & Security | `npm --workspace=services/api run test` | `6 passed` (invariant, concurrent transfers, replay, RBAC) |
| Frontend Checks | `tsc --noEmit` & `vitest run` & `next build` | Typecheck clean, `2 passed`, CSS + 13 routes built |
| Capstone Challenge | `npx tsx scripts/capstone_challenge.ts` | `PASSED` (`balanced: true`, `$52,737.6500`) |
| 5-Scenario Incident Drill | `npx tsx scripts/incident_drill.ts` | `5/5 passed`, `finalLedgerBalanced: true` |
| Encrypted Backup & Restore | `deploy/scripts/backup.ps1` + `restore-drill.ps1` | SHA-256 + AES-256 verified, migrations intact |
| Full Documentation PDF | `docs/FinCore_Complete_Documentation_37_Pages.pdf` | 37 pages, 37 topics × 7 paragraphs × 17 sentences |
