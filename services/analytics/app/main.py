import os
import time
import uuid
from fastapi import FastAPI, Header, HTTPException, Request
from fastapi.responses import JSONResponse

from app.calculations import (
    calculate_interest,
    calculate_transfer_fee,
    compute_statement_summary,
    reconcile_settlement_batch,
)
from app.risk import DECISION_DISCLAIMER, analyze_portfolio, score_transaction_risk
from app.schemas import (
    FeeRequest,
    InterestRequest,
    PortfolioReportRequest,
    ReconcileBatchRequest,
    RiskScoreRequest,
    StatementSummaryRequest,
)

INTERNAL_TOKEN = os.getenv("ANALYTICS_INTERNAL_TOKEN", "fincore-internal-analytics-token")
APP_ENV = os.getenv("APP_ENV", "local")

app = FastAPI(
    title="FinCore Financial Calculations & Risk Analytics Service",
    version="1.0.0",
    description="Exact Decimal financial calculation engine and synthetic risk analytics service.",
)

_metrics = {"requests_total": 0, "calculations_total": 0, "risk_scores_total": 0, "started_at": time.time()}


@app.middleware("http")
async def add_request_id(request: Request, call_next):
    req_id = request.headers.get("x-request-id") or str(uuid.uuid4())
    _metrics["requests_total"] += 1
    response = await call_next(request)
    response.headers["X-Request-Id"] = req_id
    return response


@app.exception_handler(Exception)
async def safe_exception_handler(_request: Request, exc: Exception):
    # Never expose tracebacks to callers
    return JSONResponse(
        status_code=500,
        content={"error": "ERR_ANALYTICS_INTERNAL", "message": "Internal calculation service error"},
    )


def verify_internal_token(x_internal_token: str | None):
    if APP_ENV in ("staging", "production") and x_internal_token != INTERNAL_TOKEN:
        raise HTTPException(status_code=401, detail="Invalid internal service token")


@app.get("/health")
def health():
    return {"status": "ok", "service": "fincore-analytics", "decimal_engine": "active"}


@app.get("/ready")
def ready():
    return {"ready": True, "disclaimer": DECISION_DISCLAIMER}


@app.get("/metrics")
def metrics():
    return {
        **_metrics,
        "uptime_seconds": int(time.time() - _metrics["started_at"]),
    }


@app.post("/api/v1/calculations/fee")
def api_calculate_fee(payload: FeeRequest):
    _metrics["calculations_total"] += 1
    return calculate_transfer_fee(payload.amount, payload.tier)


@app.post("/api/v1/calculations/interest")
def api_calculate_interest(payload: InterestRequest):
    _metrics["calculations_total"] += 1
    return calculate_interest(
        payload.principal,
        payload.annual_rate_pct,
        payload.days,
        payload.compounding_periods_per_year,
    )


@app.post("/api/v1/calculations/statement-summary")
def api_statement_summary(
    payload: StatementSummaryRequest,
    x_internal_token: str | None = Header(default=None),
):
    verify_internal_token(x_internal_token)
    _metrics["calculations_total"] += 1
    return compute_statement_summary(
        payload.opening_balance,
        [e.model_dump() for e in payload.entries],
        payload.annual_interest_rate_pct,
        payload.days_in_period,
    )


@app.post("/api/v1/calculations/reconcile")
def api_reconcile(payload: ReconcileBatchRequest):
    _metrics["calculations_total"] += 1
    return reconcile_settlement_batch(
        [r.model_dump() for r in payload.internal_records],
        [r.model_dump() for r in payload.provider_records],
    )


@app.post("/api/v1/risk/score")
def api_score_risk(
    payload: RiskScoreRequest,
    x_internal_token: str | None = Header(default=None),
):
    verify_internal_token(x_internal_token)
    _metrics["risk_scores_total"] += 1
    return score_transaction_risk(
        user_id=payload.user_id,
        transaction_id=payload.transaction_id,
        amount=payload.amount,
        recent_1h_tx_count=payload.recent_1h_tx_count,
        historical_avg_amount=payload.historical_avg_amount,
        new_beneficiaries_24h=payload.new_beneficiaries_24h,
        hour_of_day_utc=payload.hour_of_day_utc,
    )


@app.post("/api/v1/risk/portfolio-report")
def api_portfolio_report(
    payload: PortfolioReportRequest,
    x_internal_token: str | None = Header(default=None),
):
    verify_internal_token(x_internal_token)
    _metrics["risk_scores_total"] += 1
    return analyze_portfolio([t.model_dump() for t in payload.transactions])
