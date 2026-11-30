from fastapi.testclient import TestClient
from app.main import app

client = TestClient(app)


def test_health_and_ready():
    r = client.get("/health")
    assert r.status_code == 200
    assert r.json()["decimal_engine"] == "active"

    r2 = client.get("/ready")
    assert r2.status_code == 200
    assert "decision support only" in r2.json()["disclaimer"]


def test_fee_endpoint_rejects_binary_float():
    # JSON floats are parsed by Pydantic; passing float literal 12.34 must be rejected by _reject_float
    r = client.post("/api/v1/calculations/fee", json={"amount": 12.34, "tier": "STANDARD"})
    assert r.status_code == 422

    r_ok = client.post("/api/v1/calculations/fee", json={"amount": "450.00", "tier": "STANDARD"})
    assert r_ok.status_code == 200
    assert r_ok.json()["fee"] == "2.25"


def test_risk_scoring_velocity_and_disclaimer():
    r = client.post(
        "/api/v1/risk/score",
        json={
            "user_id": "u-1",
            "transaction_id": "tx-1",
            "amount": "9500.00",
            "recent_1h_tx_count": 7,
            "historical_avg_amount": "150.00",
            "new_beneficiaries_24h": 3,
            "hour_of_day_utc": 2,
        },
    )
    assert r.status_code == 200
    body = r.json()
    assert body["risk_score"] == 100.0
    assert body["severity"] == "CRITICAL"
    assert "HIGH_VELOCITY_1H" in body["rule_codes"]
    assert "STRUCTURING_THRESHOLD_BAND" in body["rule_codes"]
    assert "do not constitute proof of fraud" in body["disclaimer"]


def test_portfolio_report_with_outliers():
    r = client.post(
        "/api/v1/risk/portfolio-report",
        json={
            "transactions": [
                {"transaction_id": "t1", "user_id": "u1", "amount": "50.00", "timestamp": "2026-11-30T10:00:00Z"},
                {"transaction_id": "t2", "user_id": "u1", "amount": "60.00", "timestamp": "2026-11-30T10:05:00Z"},
                {"transaction_id": "t3", "user_id": "u2", "amount": "55.00", "timestamp": "2026-11-30T10:10:00Z"},
                {"transaction_id": "t4", "user_id": "u2", "amount": "52.00", "timestamp": "2026-11-30T10:12:00Z"},
                {"transaction_id": "t5", "user_id": "u3", "amount": "58.00", "timestamp": "2026-11-30T10:15:00Z"},
                {"transaction_id": "t6", "user_id": "u1", "amount": "8500.00", "timestamp": "2026-11-30T10:20:00Z"},
            ]
        },
    )
    assert r.status_code == 200
    data = r.json()
    assert data["total_transactions"] == 6
    assert any(o["transaction_id"] == "t6" for o in data["flagged_outliers"])
