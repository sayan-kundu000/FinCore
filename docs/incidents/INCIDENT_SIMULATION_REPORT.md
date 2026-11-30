# Financial Incident Simulation Report (Assessment 15)

All five required production-style financial incidents are reproducible via `npx tsx scripts/incident_drill.ts` and verified in automated tests (`services/api/tests/fincore.test.ts`).

## Incident 1: Duplicate Payment Webhook Event
- **Timeline**: `T+0s` Payment intent created -> `T+1s` Signed `payment_intent.succeeded` webhook (`evt_inc_dup_001`) processed -> `T+2s` Provider replays identical `evt_inc_dup_001`.
- **Root Cause**: Network retry from external payment gateway after acknowledgment delay.
- **Corrective Action & Prevention**: Unique constraint on `provider_events(provider_event_id)` deduplicates replay immediately and returns `200 DUPLICATE_IGNORED` without double-crediting wallet.

## Incident 2: Mismatched Provider Settlement Amount
- **Timeline**: `T+0s` Intent created for `$300.00` -> `T+1s` Provider webhook reports `$295.00` -> `T+2s` Reconciliation engine run triggered.
- **Root Cause**: Unaccounted provider FX/fee deduction or payload tampering.
- **Corrective Action & Prevention**: Webhook handler refuses automatic ledger credit and flags `settlements.status = 'MISMATCHED'`; `POST /api/v1/reconciliation/run` surfaces `AMOUNT_MISMATCH ($5.00)` discrepancy for Finance Admin review.

## Incident 3: Unbalanced Ledger Write Attempt
- **Timeline**: `T+0s` Rogue/buggy service attempts single-leg `CREDIT` insert of `$100.00` without matching `DEBIT`.
- **Root Cause**: Incomplete transaction builder bypassing `LedgerService.postBalancedEntries`.
- **Corrective Action & Prevention**: PostgreSQL `DEFERRABLE INITIALLY DEFERRED` constraint trigger `trg_ledger_balanced_tx` aborts commit with `FinCore double-entry invariant violation`, preserving `SUM(DEBIT) == SUM(CREDIT)`.

## Incident 4: Analytics / Dependency Latency & Outage
- **Timeline**: `T+0s` FastAPI risk service unreachable or exceeds `ANALYTICS_TIMEOUT_MS` (`5000ms`).
- **Root Cause**: Downstream Python service restart or latency spike.
- **Corrective Action & Prevention**: Express `TransfersService` uses `AbortController` timeout and fails open gracefully for non-blocking risk scoring (logged as `warn` with requestId), while `/ready` reports `analyticsService: degraded` without crashing customer transfers. Failed background jobs enter `failed_jobs` dead-letter queue for controlled recovery via `POST /api/v1/ops/jobs/failed/:id/retry`.

## Incident 5: Suspicious Velocity Activity Alert
- **Timeline**: `T+0s` Rapid burst of transfers triggers FastAPI `HIGH_VELOCITY_1H` and `STRUCTURING_THRESHOLD_BAND` rules -> `T+1s` Risk alert persisted (`HIGH`/`CRITICAL`) -> `T+5s` Operations Analyst reviews and transitions alert to `INVESTIGATING` / `ESCALATED`.
- **Root Cause**: Automated velocity threshold exceeded on synthetic account.
- **Corrective Action & Prevention**: Risk alerts carry mandatory decision-support disclaimer ("not proof of fraud") and create immutable audit trail records across triage transitions.
