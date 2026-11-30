"""
Assessment 06 - FastAPI Risk Analytics Engine.
Important: Risk scores and anomaly flags serve strictly as operational decision support
for human analysts and do NOT constitute proof of fraud.
"""

from collections import Counter
from decimal import Decimal
from statistics import mean, pstdev

DECISION_DISCLAIMER = (
    "Risk scores provide operational decision support only and do not constitute proof of fraud."
)


def score_transaction_risk(
    user_id: str,
    transaction_id: str,
    amount: Decimal,
    recent_1h_tx_count: int,
    historical_avg_amount: Decimal,
    new_beneficiaries_24h: int,
    hour_of_day_utc: int,
) -> dict:
    score = Decimal("0")
    rules: list[str] = []
    reasons: list[str] = []

    if recent_1h_tx_count >= 5:
        score += Decimal("30")
        rules.append("HIGH_VELOCITY_1H")
        reasons.append(f"High hourly transfer velocity ({recent_1h_tx_count} transactions in 1h)")

    baseline = max(historical_avg_amount, Decimal("50.00"))
    if amount >= baseline * Decimal("4"):
        score += Decimal("25")
        rules.append("AMOUNT_SPIKE_4X")
        reasons.append(f"Amount ${amount} is >= 4x historical baseline (${baseline})")

    if Decimal("9000.00") <= amount <= Decimal("9999.99"):
        score += Decimal("25")
        rules.append("STRUCTURING_THRESHOLD_BAND")
        reasons.append(f"Amount ${amount} sits just below standard $10,000 review threshold")

    if amount >= Decimal("5000.00"):
        score += Decimal("15")
        rules.append("HIGH_VALUE_TRANSFER")
        reasons.append(f"High-value transfer >= $5,000.00 (${amount})")

    if new_beneficiaries_24h >= 2:
        score += Decimal("15")
        rules.append("RAPID_BENEFICIARY_CREATION")
        reasons.append(f"{new_beneficiaries_24h} beneficiaries added within 24 hours")

    if 1 <= hour_of_day_utc <= 4:
        score += Decimal("10")
        rules.append("OFF_HOURS_ACTIVITY")
        reasons.append(f"Transfer initiated during off-hours ({hour_of_day_utc:02d}:00 UTC)")

    clamped = min(Decimal("100.00"), score)
    if clamped >= Decimal("80"):
        severity = "CRITICAL"
    elif clamped >= Decimal("60"):
        severity = "HIGH"
    elif clamped >= Decimal("30"):
        severity = "MEDIUM"
    else:
        severity = "LOW"

    explanation = "; ".join(reasons) if reasons else "Within normal synthetic behavioral baselines."
    return {
        "user_id": user_id,
        "transaction_id": transaction_id,
        "risk_score": float(clamped),
        "severity": severity,
        "rule_codes": rules,
        "explanation": explanation,
        "requires_analyst_review": clamped >= Decimal("45"),
        "disclaimer": DECISION_DISCLAIMER,
    }


def analyze_portfolio(transactions: list[dict]) -> dict:
    if not transactions:
        return {
            "total_transactions": 0,
            "mean_amount": "0.00",
            "stdev_amount": "0.00",
            "flagged_outliers": [],
            "velocity_leaders": [],
            "disclaimer": DECISION_DISCLAIMER,
        }

    amounts = [float(t["amount"]) for t in transactions]
    avg_amt = mean(amounts)
    sd_amt = pstdev(amounts) if len(amounts) > 1 else 0.0
    user_counts = Counter(t["user_id"] for t in transactions)

    outliers = []
    for t in transactions:
        amt = float(t["amount"])
        z = (amt - avg_amt) / sd_amt if sd_amt > 0 else 0.0
        if z >= 2.0 or amt >= 5000.0:
            outliers.append({
                "transaction_id": t["transaction_id"],
                "user_id": t["user_id"],
                "amount": f"{amt:.2f}",
                "z_score": round(z, 2),
                "reason": "Statistical amount outlier" if z >= 2.0 else "High-value threshold",
            })

    velocity_leaders = [
        {"user_id": uid, "tx_count": cnt}
        for uid, cnt in user_counts.most_common(5)
        if cnt >= 2
    ]

    return {
        "total_transactions": len(transactions),
        "mean_amount": f"{avg_amt:.2f}",
        "stdev_amount": f"{sd_amt:.2f}",
        "flagged_outliers": outliers,
        "velocity_leaders": velocity_leaders,
        "disclaimer": DECISION_DISCLAIMER,
    }
