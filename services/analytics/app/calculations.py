"""
Assessment 05 - Python Financial Calculations using decimal.Decimal.
All calculations enforce explicit ROUND_HALF_EVEN (banker's rounding) to prevent
IEEE-754 binary floating-point drift across fees, interest, statements, and reconciliation.
"""

from decimal import Decimal, ROUND_HALF_EVEN
from typing import Literal

TWO_PLACES = Decimal("0.01")
FOUR_PLACES = Decimal("0.0001")
HUNDRED = Decimal("100")
DAYS_IN_YEAR = Decimal("365")

FEE_RULES = {
    "STANDARD": {
        "rate_bps": Decimal("0.0050"),  # 0.50%
        "waive_below": Decimal("10.00"),
        "min_fee": Decimal("0.25"),
        "max_fee": Decimal("25.00"),
    },
    "PREMIUM": {
        "rate_bps": Decimal("0.0025"),  # 0.25%
        "waive_below": Decimal("25.00"),
        "min_fee": Decimal("0.10"),
        "max_fee": Decimal("15.00"),
    },
    "ENTERPRISE": {
        "rate_bps": Decimal("0.0010"),  # 0.10%
        "waive_below": Decimal("50.00"),
        "min_fee": Decimal("0.05"),
        "max_fee": Decimal("10.00"),
    },
}


def round_cents(value: Decimal) -> Decimal:
    return value.quantize(TWO_PLACES, rounding=ROUND_HALF_EVEN)


def round_4(value: Decimal) -> Decimal:
    return value.quantize(FOUR_PLACES, rounding=ROUND_HALF_EVEN)


def calculate_transfer_fee(
    amount: Decimal,
    tier: Literal["STANDARD", "PREMIUM", "ENTERPRISE"] = "STANDARD",
) -> dict[str, str]:
    if amount <= Decimal("0"):
        raise ValueError("Transfer amount must be positive")
    rule = FEE_RULES[tier]
    if amount < rule["waive_below"]:
        fee = Decimal("0.00")
    else:
        raw_fee = amount * rule["rate_bps"]
        fee = round_cents(raw_fee)
        if fee < rule["min_fee"]:
            fee = rule["min_fee"]
        if fee > rule["max_fee"]:
            fee = rule["max_fee"]
    total_debit = round_cents(amount + fee)
    return {
        "amount": str(round_cents(amount)),
        "tier": tier,
        "fee": str(fee),
        "total_debit": str(total_debit),
        "rounding_mode": "ROUND_HALF_EVEN",
    }


def calculate_interest(
    principal: Decimal,
    annual_rate_pct: Decimal,
    days: int,
    compounding_periods_per_year: int | None = None,
) -> dict[str, str]:
    if principal < Decimal("0") or annual_rate_pct < Decimal("0"):
        raise ValueError("Principal and interest rate must be non-negative")
    if days < 0:
        raise ValueError("Days cannot be negative")

    rate = annual_rate_pct / HUNDRED
    if compounding_periods_per_year is None:
        # Simple daily interest: P * r * (days / 365)
        raw_interest = principal * rate * (Decimal(days) / DAYS_IN_YEAR)
    else:
        # Periodic compounding across elapsed fraction of year
        n = Decimal(compounding_periods_per_year)
        periods = (Decimal(days) / DAYS_IN_YEAR) * n
        whole_periods = int(periods)
        frac_period = periods - Decimal(whole_periods)
        accrued = principal * ((Decimal("1") + rate / n) ** whole_periods)
        if frac_period > Decimal("0"):
            accrued = accrued * (Decimal("1") + (rate / n) * frac_period)
        raw_interest = accrued - principal

    interest_rounded = round_cents(raw_interest)
    ending = round_cents(principal + interest_rounded)
    return {
        "principal": str(round_cents(principal)),
        "annual_rate_pct": str(round_cents(annual_rate_pct)),
        "days": str(days),
        "interest_accrued": str(interest_rounded),
        "ending_balance": str(ending),
        "rounding_mode": "ROUND_HALF_EVEN",
    }


def compute_statement_summary(
    opening_balance: Decimal,
    entries: list[dict],
    annual_interest_rate_pct: Decimal = Decimal("2.50"),
    days_in_period: int = 30,
) -> dict[str, str | int]:
    total_credits = Decimal("0.00")
    total_debits = Decimal("0.00")
    total_fees = Decimal("0.00")

    for entry in entries:
        amt = Decimal(str(entry["amount"]))
        if entry["entry_type"] == "CREDIT":
            total_credits += amt
        else:
            total_debits += amt
            if entry.get("is_fee"):
                total_fees += amt

    total_credits = round_cents(total_credits)
    total_debits = round_cents(total_debits)
    total_fees = round_cents(total_fees)
    closing_balance = round_cents(opening_balance + total_credits - total_debits)

    avg_balance = max(Decimal("0.00"), round_cents((opening_balance + closing_balance) / Decimal("2")))
    interest_info = calculate_interest(avg_balance, annual_interest_rate_pct, days_in_period)

    return {
        "opening_balance": str(round_cents(opening_balance)),
        "total_credits": str(total_credits),
        "total_debits": str(total_debits),
        "total_fees": str(total_fees),
        "closing_balance": str(closing_balance),
        "interest_accrued": interest_info["interest_accrued"],
        "entry_count": len(entries),
        "rounding_mode": "ROUND_HALF_EVEN",
    }


def reconcile_settlement_batch(internal_records: list[dict], provider_records: list[dict]) -> dict:
    internal_map = {r["reference_id"]: r for r in internal_records}
    provider_map = {r["reference_id"]: r for r in provider_records}
    all_refs = sorted(set(internal_map.keys()) | set(provider_map.keys()))

    matched = []
    discrepancies = []
    total_discrepancy = Decimal("0.00")

    for ref in all_refs:
        int_rec = internal_map.get(ref)
        prov_rec = provider_map.get(ref)
        if int_rec and not prov_rec:
            amt = round_cents(Decimal(str(int_rec["amount"])))
            total_discrepancy += amt
            discrepancies.append({"reference_id": ref, "issue": "MISSING_PROVIDER", "difference": str(amt)})
        elif prov_rec and not int_rec:
            amt = round_cents(Decimal(str(prov_rec["amount"])))
            total_discrepancy += amt
            discrepancies.append({"reference_id": ref, "issue": "MISSING_INTERNAL", "difference": str(amt)})
        else:
            int_amt = round_cents(Decimal(str(int_rec["amount"])))
            prov_amt = round_cents(Decimal(str(prov_rec["amount"])))
            if int_amt != prov_amt:
                diff = abs(int_amt - prov_amt)
                total_discrepancy += diff
                discrepancies.append({
                    "reference_id": ref,
                    "issue": "AMOUNT_MISMATCH",
                    "internal_amount": str(int_amt),
                    "provider_amount": str(prov_amt),
                    "difference": str(diff),
                })
            elif int_rec["status"] != prov_rec["status"]:
                discrepancies.append({
                    "reference_id": ref,
                    "issue": "STATUS_MISMATCH",
                    "internal_status": int_rec["status"],
                    "provider_status": prov_rec["status"],
                    "difference": "0.00",
                })
            else:
                matched.append({"reference_id": ref, "amount": str(int_amt)})

    return {
        "total_checked": len(all_refs),
        "matched_count": len(matched),
        "mismatch_count": len(discrepancies),
        "total_discrepancy_amount": str(round_cents(total_discrepancy)),
        "discrepancies": discrepancies,
    }
