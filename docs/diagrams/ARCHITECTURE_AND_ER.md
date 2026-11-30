# FinCore System Architecture, ER Model & Data-Flow Diagrams

## 1. System Architecture Diagram
```mermaid
flowchart LR
  User["Customer / Ops Browser"] -->|HTTPS 443| Nginx["Nginx Reverse Proxy (TLS + Rate Limit)"]
  Nginx -->|HTTP 3000| Web["Next.js App Router UI (React + TS + TanStack Query + Zod)"]
  Nginx -->|/api/v1 -> 4000| API["Node.js / Express REST API (Auth, RBAC, Ledger, Transfers, Payments)"]
  API -->|SQL + Row Locks + Triggers| PG[("PostgreSQL 16 (System of Record)")]
  API -->|Cache + Async Jobs| Redis[("Redis + BullMQ / DLQ")]
  Worker["FinCore Async Worker"] --> Redis
  Worker --> PG
  API -->|HTTP + Timeout + Token| FastAPI["Python 3 FastAPI (Decimal Calculations + Risk Analytics)"]
  Webhook["SimulatedPay Sandbox"] -->|HMAC-SHA256 Signed POST| API
```

## 2. Database Entity-Relationship Diagram
```mermaid
erDiagram
  USERS ||--o{ SESSIONS : owns
  USERS ||--|| CUSTOMER_PROFILES : has
  USERS ||--o{ ACCOUNTS : owns
  ACCOUNTS ||--|| WALLETS : exposes
  USERS ||--o{ BENEFICIARIES : saves
  TRANSACTIONS ||--|{ LEDGER_ENTRIES : posts
  ACCOUNTS ||--o{ LEDGER_ENTRIES : records
  ACCOUNTS ||--o{ HOLDS : reserves
  TRANSACTIONS ||--o{ DISPUTES : subject_of
  PAYMENT_INTENTS ||--o{ SETTLEMENTS : settles
  RECONCILIATION_RUNS ||--|{ RECONCILIATION_ITEMS : contains
  USERS ||--o{ RISK_ALERTS : flagged_in
  ACCOUNTS ||--o{ STATEMENTS : summarizes
  USERS ||--o{ AUDIT_LOGS : triggers
```

## 3. Atomic Double-Entry Transfer & Risk Data Flow
```mermaid
sequenceDiagram
  participant UI as Next.js UI
  participant API as Express API
  participant PG as PostgreSQL
  participant PY as FastAPI Analytics

  UI->>API: POST /api/v1/transfers (Idempotency-Key, PIN)
  API->>PG: Check idempotency_keys (replay or conflict)
  API->>PG: BEGIN TRANSACTION
  API->>PG: SELECT accounts ORDER BY id FOR UPDATE
  API->>PG: Place ACTIVE hold -> Verify available >= amount+fee
  API->>PG: Release hold + INSERT debit/credit ledger_entries
  PG-->>PG: Deferred trigger verifies SUM(DEBIT) == SUM(CREDIT)
  API->>PG: COMMIT + Save idempotency response + Audit log
  API-->>UI: 201 Settled Transaction
  API->>PY: Async POST /api/v1/risk/score (5s timeout)
  PY-->>API: Risk score + decision-support disclaimer
```
