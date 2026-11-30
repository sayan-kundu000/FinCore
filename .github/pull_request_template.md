## Summary
Describe the business change or defect fixed and link the relevant Assessment number (e.g., Assessment 07).

## Change Classification
- [ ] Feature (`feat:`)
- [ ] Bug Fix (`fix:`)
- [ ] Hotfix (`hotfix:`)
- [ ] Database Migration (requires migration review & rollback notes)
- [ ] Ledger / Financial Calculation Logic (requires invariant verification)
- [ ] Documentation / Governance (`docs:`)

## Financial & Security Checklist
- [ ] Server-side validation and RBAC/ownership authorization enforced
- [ ] Ledger entries remain immutable and strictly balanced (`SUM(DEBIT) == SUM(CREDIT)`)
- [ ] Calculations use `Decimal` / fixed-point `NUMERIC(19, 4)` (no binary floats)
- [ ] No secrets, credentials, or real financial/personal data committed
- [ ] Automated tests added/updated for success, invalid input, auth/boundary, and failure paths
- [ ] OpenAPI / documentation updated if API contracts changed

## Verification Evidence
Paste test command output and CI run links here.
