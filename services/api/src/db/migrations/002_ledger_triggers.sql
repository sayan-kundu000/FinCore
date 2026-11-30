-- FinCore Migration 002: Immutability & Double-Entry Balance Invariant Triggers

CREATE OR REPLACE FUNCTION fincore_prevent_ledger_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'FinCore invariant violation: ledger_entries are immutable and cannot be modified or deleted';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_ledger_entries_immutable ON ledger_entries;
CREATE TRIGGER trg_ledger_entries_immutable
BEFORE UPDATE OR DELETE ON ledger_entries
FOR EACH ROW
EXECUTE FUNCTION fincore_prevent_ledger_mutation();

CREATE OR REPLACE FUNCTION fincore_prevent_audit_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'FinCore invariant violation: audit_logs are immutable and cannot be modified or deleted';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON audit_logs;
CREATE TRIGGER trg_audit_logs_immutable
BEFORE UPDATE OR DELETE ON audit_logs
FOR EACH ROW
EXECUTE FUNCTION fincore_prevent_audit_mutation();

CREATE OR REPLACE FUNCTION fincore_check_balanced_transaction()
RETURNS TRIGGER AS $$
DECLARE
  total_debit NUMERIC(19, 4);
  total_credit NUMERIC(19, 4);
  entry_count INTEGER;
BEGIN
  SELECT
    COALESCE(SUM(CASE WHEN entry_type = 'DEBIT' THEN amount ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN entry_type = 'CREDIT' THEN amount ELSE 0 END), 0),
    COUNT(*)
  INTO total_debit, total_credit, entry_count
  FROM ledger_entries
  WHERE transaction_id = NEW.transaction_id;

  IF entry_count < 2 THEN
    RAISE EXCEPTION 'FinCore double-entry invariant violation: transaction % must have at least 2 ledger entries (found %)', NEW.transaction_id, entry_count;
  END IF;

  IF total_debit <> total_credit THEN
    RAISE EXCEPTION 'FinCore double-entry invariant violation: transaction % unbalanced (debit=%, credit=%)', NEW.transaction_id, total_debit, total_credit;
  END IF;

  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_ledger_balanced_tx ON ledger_entries;
CREATE CONSTRAINT TRIGGER trg_ledger_balanced_tx
AFTER INSERT ON ledger_entries
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
EXECUTE FUNCTION fincore_check_balanced_transaction();
