# FinCore Financial API Contracts (Assessment 13)

## 1. Response Envelope & Request Correlation
Every response carries `X-Request-Id` and conforms to:
```json
{
  "success": true,
  "data": {},
  "error": null,
  "meta": {
    "requestId": "uuid",
    "timestamp": "2026-11-30T12:00:00.000Z",
    "pagination": { "limit": 25, "offset": 0, "count": 10 }
  }
}
```

## 2. Transaction Lifecycle State Machine
- Valid transitions:
  - `INITIATED -> PENDING | PROCESSING | FAILED`
  - `PENDING -> PROCESSING | SETTLED | FAILED`
  - `PROCESSING -> SETTLED | FAILED`
  - `SETTLED -> REVERSED`
  - Terminal states: `FAILED`, `REVERSED`
- Any invalid transition throws `422 ERR_INVALID_TRANSITION`.

## 3. Double-Entry Ledger Semantics
- All monetary columns use PostgreSQL `NUMERIC(19, 4)`.
- Customer wallets (`LIABILITY`), Fee Revenue (`REVENUE`), and Settlement Pools (`LIABILITY`) increase on `CREDIT` and decrease on `DEBIT`.
- Treasury (`ASSET`) increases on `DEBIT` and decreases on `CREDIT`.
- Database trigger `trg_ledger_entries_immutable` blocks `UPDATE` and `DELETE` on `ledger_entries`.
- Deferred constraint trigger `trg_ledger_balanced_tx` ensures `SUM(DEBIT) == SUM(CREDIT)` for every committed `transaction_id`.

## 4. Idempotency Contract
- `POST /api/v1/transfers` requires `Idempotency-Key` header (min 6 characters).
- Identical key + identical SHA-256 request body hash returns original cached response (`idempotentReplay: true`).
- Identical key + different payload returns `409 ERR_IDEMPOTENCY_CONFLICT`.

## 5. Standardized Error Codes
| HTTP | Code | Meaning |
|---|---|---|
| 400 | `ERR_VALIDATION` | Zod schema validation failure |
| 401 | `ERR_UNAUTHORIZED` | Missing/expired/revoked JWT or invalid credentials |
| 401 | `ERR_INVALID_WEBHOOK_SIG` | HMAC signature mismatch or replay timestamp expired |
| 403 | `ERR_FORBIDDEN` | Insufficient RBAC role or resource ownership mismatch |
| 403 | `ERR_REAUTH_REQUIRED` | Sensitive action requires `POST /api/v1/auth/reauth` |
| 403 | `ERR_TX_CONFIRMATION_REQUIRED` | Transfer >= $500 requires `transactionPin` |
| 409 | `ERR_IDEMPOTENCY_CONFLICT` | Same idempotency key reused with altered payload |
| 422 | `ERR_INSUFFICIENT_FUNDS` | `balance - held_balance < amount + fee` |
| 422 | `ERR_LEDGER_INVARIANT` | Database immutability or balance constraint triggered |

## 6. Webhook Signature Format
- Header `X-Webhook-Timestamp`: Unix epoch seconds (must be within `WEBHOOK_TOLERANCE_SECONDS`, default `300`).
- Header `X-Webhook-Signature`: `v1=<hex(HMAC-SHA256(WEBHOOK_SIGNING_SECRET, "<timestamp>.<rawBody>"))>`.
- Verified via `crypto.timingSafeEqual`. Duplicate `provider_event_id` values are deduplicated in `provider_events`.

## 7. Pagination & Statement Exports
- Collections accept `limit` (1–100) and `offset` (>= 0).
- `GET /api/v1/statements/:id/export?format=csv` returns RFC 4180 CSV; `?format=json` returns JSON.

## 8. Test-Mode Setup
- Set `PAYMENT_PROVIDER_MODE=sandbox`, `APP_ENV=local`, and `DB_DRIVER=pglite` (or `postgres`).
- Use `POST /api/v1/webhooks/simulate-signed` for sandbox webhook testing without external payment credentials.
