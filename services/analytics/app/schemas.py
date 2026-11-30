from decimal import Decimal
from typing import Literal, Optional
from pydantic import BaseModel, Field, field_validator


def _reject_float(val: object) -> Decimal:
    if isinstance(val, float):
        raise ValueError("Binary float values are forbidden for monetary inputs; pass string or Decimal")
    return Decimal(str(val))


class FeeRequest(BaseModel):
    amount: Decimal
    tier: Literal["STANDARD", "PREMIUM", "ENTERPRISE"] = "STANDARD"

    @field_validator("amount", mode="before")
    @classmethod
    def check_amount(cls, v: object) -> Decimal:
        d = _reject_float(v)
        if d <= Decimal("0"):
            raise ValueError("Amount must be greater than zero")
        return d


class InterestRequest(BaseModel):
    principal: Decimal
    annual_rate_pct: Decimal
    days: int = Field(ge=0, le=36500)
    compounding_periods_per_year: Optional[int] = Field(default=None, ge=1, le=365)

    @field_validator("principal", "annual_rate_pct", mode="before")
    @classmethod
    def check_decimals(cls, v: object) -> Decimal:
        d = _reject_float(v)
        if d < Decimal("0"):
            raise ValueError("Principal and rate cannot be negative")
        return d


class StatementEntryIn(BaseModel):
    entry_type: Literal["DEBIT", "CREDIT"]
    amount: Decimal
    is_fee: bool = False

    @field_validator("amount", mode="before")
    @classmethod
    def check_entry_amount(cls, v: object) -> Decimal:
        d = _reject_float(v)
        if d <= Decimal("0"):
            raise ValueError("Entry amount must be positive")
        return d


class StatementSummaryRequest(BaseModel):
    opening_balance: Decimal
    annual_interest_rate_pct: Decimal = Decimal("2.50")
    days_in_period: int = Field(default=30, ge=1, le=366)
    entries: list[StatementEntryIn] = Field(default_factory=list)

    @field_validator("opening_balance", "annual_interest_rate_pct", mode="before")
    @classmethod
    def check_dec(cls, v: object) -> Decimal:
        return _reject_float(v)


class ReconcileItemIn(BaseModel):
    reference_id: str = Field(min_length=1)
    amount: Decimal
    status: str = "SETTLED"

    @field_validator("amount", mode="before")
    @classmethod
    def check_amt(cls, v: object) -> Decimal:
        d = _reject_float(v)
        if d < Decimal("0"):
            raise ValueError("Amount cannot be negative")
        return d


class ReconcileBatchRequest(BaseModel):
    internal_records: list[ReconcileItemIn]
    provider_records: list[ReconcileItemIn]


class RiskScoreRequest(BaseModel):
    user_id: str = Field(min_length=1)
    transaction_id: str = Field(min_length=1)
    amount: Decimal
    recent_1h_tx_count: int = Field(ge=0, default=1)
    historical_avg_amount: Decimal = Decimal("100.00")
    new_beneficiaries_24h: int = Field(ge=0, default=0)
    hour_of_day_utc: int = Field(ge=0, le=23, default=12)

    @field_validator("amount", "historical_avg_amount", mode="before")
    @classmethod
    def check_risk_decimals(cls, v: object) -> Decimal:
        d = _reject_float(v)
        if d < Decimal("0"):
            raise ValueError("Monetary values cannot be negative")
        return d


class PortfolioTxIn(BaseModel):
    transaction_id: str
    user_id: str
    amount: Decimal
    timestamp: str

    @field_validator("amount", mode="before")
    @classmethod
    def check_tx_amt(cls, v: object) -> Decimal:
        return _reject_float(v)


class PortfolioReportRequest(BaseModel):
    transactions: list[PortfolioTxIn] = Field(default_factory=list)
