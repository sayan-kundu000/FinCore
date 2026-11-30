from decimal import Decimal
import pytest
from app.calculations import (
    calculate_interest,
    calculate_transfer_fee,
    compute_statement_summary,
    reconcile_settlement_batch,
    round_cents,
)


def test_fee_tiers_and_waiver_boundaries():
    # Below $10.00 waived in STANDARD
    assert calculate_transfer_fee(Decimal("9.99"), "STANDARD")["fee"] == "0.00"
    # At $10.00 minimum $0.25 applies (0.5% of 10 = 0.05 < 0.25)
    assert calculate_transfer_fee(Decimal("10.00"), "STANDARD")["fee"] == "0.25"
    # Typical $450.00 -> 2.25 fee
    res = calculate_transfer_fee(Decimal("450.00"), "STANDARD")
    assert res["fee"] == "2.25"
    assert res["total_debit"] == "452.25"
    # Max cap at $25.00
    assert calculate_transfer_fee(Decimal("20000.00"), "STANDARD")["fee"] == "25.00"
    # Enterprise tier
    assert calculate_transfer_fee(Decimal("1000.00"), "ENTERPRISE")["fee"] == "1.00"


def test_bankers_rounding_half_even_boundaries():
    # Halfway cases round to nearest even cent
    assert round_cents(Decimal("1.005")) == Decimal("1.00")
    assert round_cents(Decimal("1.015")) == Decimal("1.02")
    assert round_cents(Decimal("1.025")) == Decimal("1.02")
    assert round_cents(Decimal("1.035")) == Decimal("1.04")


def test_decimal_avoids_float_drift():
    total = Decimal("0")
    for _ in range(10):
        total += Decimal("0.1")
    assert total == Decimal("1.0")


def test_interest_simple_and_compound():
    simple = calculate_interest(Decimal("10000.00"), Decimal("3.65"), 100)
    assert simple["interest_accrued"] == "100.00"
    assert simple["ending_balance"] == "10100.00"

    comp = calculate_interest(Decimal("10000.00"), Decimal("12.00"), 365, compounding_periods_per_year=12)
    assert Decimal(comp["interest_accrued"]) > Decimal("1200.00")


def test_statement_summary_and_reconciliation():
    stmt = compute_statement_summary(
        Decimal("1000.00"),
        [
            {"entry_type": "CREDIT", "amount": "500.00", "is_fee": False},
            {"entry_type": "DEBIT", "amount": "200.00", "is_fee": False},
            {"entry_type": "DEBIT", "amount": "1.00", "is_fee": True},
        ],
        Decimal("2.50"),
        30,
    )
    assert stmt["closing_balance"] == "1299.00"
    assert stmt["total_fees"] == "1.00"

    rec = reconcile_settlement_batch(
        [{"reference_id": "TX-1", "amount": "100.00", "status": "SETTLED"}, {"reference_id": "TX-2", "amount": "50.00", "status": "SETTLED"}],
        [{"reference_id": "TX-1", "amount": "100.00", "status": "SETTLED"}, {"reference_id": "TX-2", "amount": "45.00", "status": "SETTLED"}, {"reference_id": "TX-3", "amount": "10.00", "status": "SETTLED"}],
    )
    assert rec["matched_count"] == 1
    assert rec["mismatch_count"] == 2
    assert rec["total_discrepancy_amount"] == "15.00"


def test_invalid_inputs_raise_value_error():
    with pytest.raises(ValueError):
        calculate_transfer_fee(Decimal("0.00"), "STANDARD")
    with pytest.raises(ValueError):
        calculate_interest(Decimal("-100.00"), Decimal("2.0"), 10)


def test_zero_day_interest_boundary():
    result = calculate_interest(Decimal("10000.00"), Decimal("5.00"), 0)
    assert result["interest_accrued"] == "0.00"
    assert result["ending_balance"] == "10000.00"

