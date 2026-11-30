"""
Benchmark & Correctness Proof (Assessment 05 & 06):
Demonstrates binary float drift vs Decimal exactness and measures calculation/risk throughput.
"""

import time
from decimal import Decimal
from app.calculations import calculate_transfer_fee, calculate_interest
from app.risk import score_transaction_risk


def run_benchmark() -> dict:
    # 1. Precision proof: binary float vs Decimal (0.1 * 3 in IEEE-754 = 0.30000000000000004)
    float_sum = sum([0.1] * 3)
    decimal_sum = sum([Decimal("0.1")] * 3, Decimal("0"))
    float_drift = float_sum != 0.3

    # 2. Throughput: 10,000 fee calculations + 10,000 risk evaluations
    t0 = time.perf_counter()
    for i in range(1, 10001):
        calculate_transfer_fee(Decimal(f"{i}.25"), "STANDARD")
    fee_elapsed_ms = (time.perf_counter() - t0) * 1000

    t1 = time.perf_counter()
    for i in range(1, 10001):
        score_transaction_risk(
            user_id="bench-user",
            transaction_id=f"tx-{i}",
            amount=Decimal("9500.00") if i % 10 == 0 else Decimal("125.00"),
            recent_1h_tx_count=6 if i % 10 == 0 else 1,
            historical_avg_amount=Decimal("200.00"),
            new_beneficiaries_24h=0,
            hour_of_day_utc=14,
        )
    risk_elapsed_ms = (time.perf_counter() - t1) * 1000

    interest_sample = calculate_interest(Decimal("10000.00"), Decimal("4.50"), 90, 12)
    return {
        "float_10x_0_1": repr(float_sum),
        "decimal_10x_0_1": str(decimal_sum),
        "binary_float_drift_detected": float_drift,
        "10k_fee_calculations_ms": round(fee_elapsed_ms, 2),
        "10k_risk_evaluations_ms": round(risk_elapsed_ms, 2),
        "sample_compound_interest": interest_sample,
    }


if __name__ == "__main__":
    import json
    print(json.dumps(run_benchmark(), indent=2))
