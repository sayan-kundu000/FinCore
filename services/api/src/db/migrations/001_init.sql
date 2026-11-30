-- FinCore Migration 001: Core Financial, Ledger, Auth, Payments, Risk & Audit Schema
-- Uses fixed-point NUMERIC(19, 4) for all monetary amounts. Never binary floating-point.

CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('customer', 'support_agent', 'operations_analyst', 'finance_admin', 'platform_admin')),
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'LOCKED', 'SUSPENDED')),
  mfa_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  mfa_secret TEXT,
  transaction_pin_hash TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sessions (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  refresh_token_hash TEXT NOT NULL UNIQUE,
  ip_address TEXT,
  user_agent TEXT,
  mfa_verified BOOLEAN NOT NULL DEFAULT FALSE,
  last_reauth_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sessions_user_active ON sessions(user_id, revoked_at, expires_at);

CREATE TABLE IF NOT EXISTS customer_profiles (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  phone TEXT NOT NULL,
  kyc_tier TEXT NOT NULL DEFAULT 'SIMULATED_VERIFIED' CHECK (kyc_tier IN ('UNVERIFIED', 'SIMULATED_BASIC', 'SIMULATED_VERIFIED')),
  country_code CHAR(2) NOT NULL DEFAULT 'US',
  daily_transfer_limit NUMERIC(19, 4) NOT NULL DEFAULT 10000.0000 CHECK (daily_transfer_limit >= 0),
  is_flagged BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS accounts (
  id UUID PRIMARY KEY,
  account_number TEXT NOT NULL UNIQUE,
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  account_type TEXT NOT NULL CHECK (account_type IN ('ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE')),
  category TEXT NOT NULL CHECK (category IN ('CUSTOMER_WALLET', 'SYSTEM_TREASURY', 'SYSTEM_CLEARING', 'FEE_REVENUE', 'SETTLEMENT_POOL', 'ESCROW_HOLD')),
  currency CHAR(3) NOT NULL DEFAULT 'USD',
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'FROZEN', 'CLOSED')),
  balance NUMERIC(19, 4) NOT NULL DEFAULT 0.0000,
  held_balance NUMERIC(19, 4) NOT NULL DEFAULT 0.0000 CHECK (held_balance >= 0),
  version INTEGER NOT NULL DEFAULT 1,
  is_simulated BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_customer_wallet_non_negative CHECK (
    category <> 'CUSTOMER_WALLET' OR (balance >= 0 AND balance >= held_balance)
  )
);

CREATE INDEX IF NOT EXISTS idx_accounts_user_currency ON accounts(user_id, currency);
CREATE INDEX IF NOT EXISTS idx_accounts_category ON accounts(category, currency);

CREATE TABLE IF NOT EXISTS wallets (
  id UUID PRIMARY KEY,
  account_id UUID NOT NULL UNIQUE REFERENCES accounts(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  currency CHAR(3) NOT NULL DEFAULT 'USD',
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  is_simulated BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_wallets_user ON wallets(user_id);

CREATE TABLE IF NOT EXISTS beneficiaries (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  account_number TEXT NOT NULL,
  bank_code TEXT NOT NULL DEFAULT 'FINCORE-SIM',
  currency CHAR(3) NOT NULL DEFAULT 'USD',
  nickname TEXT,
  status TEXT NOT NULL DEFAULT 'VERIFIED' CHECK (status IN ('PENDING', 'VERIFIED', 'BLOCKED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, account_number)
);

CREATE INDEX IF NOT EXISTS idx_beneficiaries_user ON beneficiaries(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS transactions (
  id UUID PRIMARY KEY,
  reference_code TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL CHECK (type IN ('TRANSFER', 'DEPOSIT', 'WITHDRAWAL', 'PAYMENT_INTENT', 'REFUND', 'REVERSAL', 'FEE', 'INTEREST')),
  status TEXT NOT NULL CHECK (status IN ('INITIATED', 'PENDING', 'PROCESSING', 'SETTLED', 'FAILED', 'REVERSED')),
  source_account_id UUID REFERENCES accounts(id),
  destination_account_id UUID REFERENCES accounts(id),
  beneficiary_id UUID REFERENCES beneficiaries(id),
  amount NUMERIC(19, 4) NOT NULL CHECK (amount > 0),
  fee_amount NUMERIC(19, 4) NOT NULL DEFAULT 0.0000 CHECK (fee_amount >= 0),
  currency CHAR(3) NOT NULL DEFAULT 'USD',
  description TEXT,
  idempotency_key TEXT,
  related_transaction_id UUID REFERENCES transactions(id),
  initiated_by UUID REFERENCES users(id),
  failure_reason TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  settled_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_transactions_src_created ON transactions(source_account_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_transactions_dst_created ON transactions(destination_account_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_transactions_status_created ON transactions(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_transactions_user_created ON transactions(initiated_by, created_at DESC);

CREATE TABLE IF NOT EXISTS ledger_entries (
  id UUID PRIMARY KEY,
  transaction_id UUID NOT NULL REFERENCES transactions(id) ON DELETE RESTRICT,
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
  entry_type TEXT NOT NULL CHECK (entry_type IN ('DEBIT', 'CREDIT')),
  amount NUMERIC(19, 4) NOT NULL CHECK (amount > 0),
  currency CHAR(3) NOT NULL DEFAULT 'USD',
  running_balance NUMERIC(19, 4) NOT NULL,
  description TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ledger_entries_account_created ON ledger_entries(account_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ledger_entries_tx ON ledger_entries(transaction_id);

CREATE TABLE IF NOT EXISTS holds (
  id UUID PRIMARY KEY,
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
  transaction_id UUID REFERENCES transactions(id) ON DELETE SET NULL,
  amount NUMERIC(19, 4) NOT NULL CHECK (amount > 0),
  reason TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('ACTIVE', 'CAPTURED', 'RELEASED', 'EXPIRED')),
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_holds_account_status ON holds(account_id, status);

CREATE TABLE IF NOT EXISTS payment_intents (
  id UUID PRIMARY KEY,
  provider TEXT NOT NULL DEFAULT 'SIMULATED_PAY',
  provider_intent_id TEXT NOT NULL UNIQUE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  wallet_account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
  transaction_id UUID REFERENCES transactions(id),
  amount NUMERIC(19, 4) NOT NULL CHECK (amount > 0),
  currency CHAR(3) NOT NULL DEFAULT 'USD',
  status TEXT NOT NULL CHECK (status IN ('REQUIRES_CONFIRMATION', 'PROCESSING', 'SUCCEEDED', 'FAILED', 'CANCELLED', 'REFUNDED')),
  client_secret TEXT NOT NULL,
  idempotency_key TEXT,
  failure_code TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payment_intents_user ON payment_intents(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS settlements (
  id UUID PRIMARY KEY,
  payment_intent_id UUID REFERENCES payment_intents(id),
  transaction_id UUID REFERENCES transactions(id),
  provider_event_id TEXT UNIQUE,
  gross_amount NUMERIC(19, 4) NOT NULL CHECK (gross_amount >= 0),
  provider_fee NUMERIC(19, 4) NOT NULL DEFAULT 0.0000 CHECK (provider_fee >= 0),
  net_amount NUMERIC(19, 4) NOT NULL,
  currency CHAR(3) NOT NULL DEFAULT 'USD',
  status TEXT NOT NULL CHECK (status IN ('PENDING', 'SETTLED', 'FAILED', 'MISMATCHED')),
  settled_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS refunds (
  id UUID PRIMARY KEY,
  original_transaction_id UUID NOT NULL REFERENCES transactions(id),
  refund_transaction_id UUID REFERENCES transactions(id),
  payment_intent_id UUID REFERENCES payment_intents(id),
  amount NUMERIC(19, 4) NOT NULL CHECK (amount > 0),
  reason TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('PENDING', 'COMPLETED', 'FAILED')),
  requested_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS disputes (
  id UUID PRIMARY KEY,
  transaction_id UUID NOT NULL REFERENCES transactions(id),
  user_id UUID NOT NULL REFERENCES users(id),
  reason_code TEXT NOT NULL CHECK (reason_code IN ('UNAUTHORIZED', 'DUPLICATE_CHARGE', 'AMOUNT_MISMATCH', 'SERVICE_NOT_RECEIVED', 'OTHER')),
  description TEXT NOT NULL,
  amount NUMERIC(19, 4) NOT NULL CHECK (amount > 0),
  status TEXT NOT NULL CHECK (status IN ('OPEN', 'UNDER_REVIEW', 'RESOLVED_REFUNDED', 'REJECTED')),
  assigned_to UUID REFERENCES users(id),
  resolution_notes TEXT,
  refund_transaction_id UUID REFERENCES transactions(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_disputes_status ON disputes(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_disputes_user ON disputes(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS provider_events (
  id UUID PRIMARY KEY,
  provider TEXT NOT NULL,
  provider_event_id TEXT NOT NULL UNIQUE,
  event_type TEXT NOT NULL,
  payload JSONB NOT NULL,
  signature_valid BOOLEAN NOT NULL,
  processing_status TEXT NOT NULL CHECK (processing_status IN ('RECEIVED', 'PROCESSED', 'DUPLICATE', 'FAILED', 'REJECTED')),
  error_message TEXT,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  processed_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS reconciliation_runs (
  id UUID PRIMARY KEY,
  run_by UUID REFERENCES users(id),
  status TEXT NOT NULL CHECK (status IN ('COMPLETED', 'DISCREPANCIES_FOUND', 'FAILED')),
  total_checked INTEGER NOT NULL DEFAULT 0,
  matched_count INTEGER NOT NULL DEFAULT 0,
  mismatch_count INTEGER NOT NULL DEFAULT 0,
  discrepancy_amount NUMERIC(19, 4) NOT NULL DEFAULT 0.0000,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS reconciliation_items (
  id UUID PRIMARY KEY,
  run_id UUID NOT NULL REFERENCES reconciliation_runs(id) ON DELETE CASCADE,
  transaction_id UUID REFERENCES transactions(id),
  provider_event_id TEXT,
  expected_amount NUMERIC(19, 4) NOT NULL DEFAULT 0.0000,
  provider_amount NUMERIC(19, 4) NOT NULL DEFAULT 0.0000,
  match_status TEXT NOT NULL CHECK (match_status IN ('MATCHED', 'AMOUNT_MISMATCH', 'MISSING_INTERNAL', 'MISSING_PROVIDER', 'STATUS_MISMATCH')),
  notes TEXT,
  resolved BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS risk_alerts (
  id UUID PRIMARY KEY,
  user_id UUID REFERENCES users(id),
  transaction_id UUID REFERENCES transactions(id),
  risk_score NUMERIC(5, 2) NOT NULL CHECK (risk_score >= 0 AND risk_score <= 100),
  severity TEXT NOT NULL CHECK (severity IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
  rule_codes JSONB NOT NULL DEFAULT '[]'::jsonb,
  explanation TEXT NOT NULL,
  decision_disclaimer TEXT NOT NULL DEFAULT 'Risk scores provide operational decision support only and do not constitute proof of fraud.',
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'INVESTIGATING', 'DISMISSED', 'ESCALATED')),
  reviewed_by UUID REFERENCES users(id),
  review_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_risk_alerts_status ON risk_alerts(status, severity, created_at DESC);

CREATE TABLE IF NOT EXISTS statements (
  id UUID PRIMARY KEY,
  account_id UUID NOT NULL REFERENCES accounts(id),
  user_id UUID NOT NULL REFERENCES users(id),
  period_start TIMESTAMPTZ NOT NULL,
  period_end TIMESTAMPTZ NOT NULL,
  opening_balance NUMERIC(19, 4) NOT NULL,
  total_credits NUMERIC(19, 4) NOT NULL,
  total_debits NUMERIC(19, 4) NOT NULL,
  total_fees NUMERIC(19, 4) NOT NULL,
  interest_earned NUMERIC(19, 4) NOT NULL DEFAULT 0.0000,
  closing_balance NUMERIC(19, 4) NOT NULL,
  entry_count INTEGER NOT NULL DEFAULT 0,
  checksum TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS notifications (
  id UUID PRIMARY KEY,
  user_id UUID REFERENCES users(id),
  channel TEXT NOT NULL CHECK (channel IN ('EMAIL_SANDBOX', 'SMS_SANDBOX', 'IN_APP')),
  recipient TEXT NOT NULL,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'SENT_SANDBOX',
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY,
  actor_user_id UUID REFERENCES users(id),
  actor_role TEXT,
  action TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id TEXT,
  request_id TEXT,
  ip_address TEXT,
  outcome TEXT NOT NULL CHECK (outcome IN ('SUCCESS', 'DENIED', 'FAILURE')),
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_actor_created ON audit_logs(actor_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_resource ON audit_logs(resource_type, resource_id);

CREATE TABLE IF NOT EXISTS idempotency_keys (
  id UUID PRIMARY KEY,
  scope_user_id UUID REFERENCES users(id),
  endpoint TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  response_status INTEGER,
  response_body JSONB,
  status TEXT NOT NULL CHECK (status IN ('IN_PROGRESS', 'COMPLETED', 'FAILED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  UNIQUE (scope_user_id, endpoint, idempotency_key)
);

CREATE TABLE IF NOT EXISTS failed_jobs (
  id UUID PRIMARY KEY,
  queue_name TEXT NOT NULL,
  job_name TEXT NOT NULL,
  idempotency_key TEXT,
  payload JSONB NOT NULL,
  error_message TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'FAILED' CHECK (status IN ('FAILED', 'RETRIED', 'RESOLVED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
