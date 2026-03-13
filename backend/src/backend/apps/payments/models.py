import datetime
from enum import StrEnum

from advanced_alchemy.base import IdentityAuditBase
from advanced_alchemy.types import DateTimeUTC
from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    ForeignKey,
    Integer,
    String,
    Text,
)
from sqlalchemy import (
    Enum as SQLAlchemyEnum,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from backend.apps.bookings.models import BookingModel


def _enum_values(enum_cls: type[StrEnum]) -> list[str]:
    return [item.value for item in enum_cls]


class PaymentStatus(StrEnum):
    PENDING = "pending"
    SUCCEEDED = "succeeded"
    EXPIRED = "expired"
    REFUNDED = "refunded"


class PayoutStatus(StrEnum):
    SUCCEEDED = "succeeded"
    FAILED = "failed"


class PaymentModel(IdentityAuditBase):
    __tablename__ = "payment"
    __table_args__ = (
        CheckConstraint(
            "amount_cents > 0",
            name="ck_payment_amount_positive",
        ),
        CheckConstraint(
            "char_length(currency) = 3 AND currency = upper(currency)",
            name="ck_payment_currency_iso3_upper",
        ),
    )

    booking_id: Mapped[int] = mapped_column(
        ForeignKey("booking.id", ondelete="CASCADE"),
        unique=True,
        index=True,
    )
    status: Mapped[PaymentStatus] = mapped_column(
        SQLAlchemyEnum(
            PaymentStatus,
            name="payment_status",
            native_enum=False,
            values_callable=_enum_values,
        ),
        default=PaymentStatus.PENDING,
        index=True,
    )
    stripe_checkout_session_id: Mapped[str | None] = mapped_column(
        String(255), unique=True, index=True, default=None
    )
    stripe_payment_intent_id: Mapped[str | None] = mapped_column(
        String(255), unique=True, index=True, default=None
    )
    stripe_charge_id: Mapped[str | None] = mapped_column(
        String(255), unique=True, index=True, default=None
    )
    amount_cents: Mapped[int] = mapped_column(Integer)
    currency: Mapped[str] = mapped_column(String(3), default="USD")
    checkout_url: Mapped[str | None] = mapped_column(String(2048), default=None)
    paid_at: Mapped[datetime.datetime | None] = mapped_column(
        DateTimeUTC(timezone=True), default=None
    )
    refunded_at: Mapped[datetime.datetime | None] = mapped_column(
        DateTimeUTC(timezone=True), default=None
    )

    booking: Mapped[BookingModel] = relationship(
        back_populates="payment",
        lazy="selectin",
    )


class PayoutModel(IdentityAuditBase):
    __tablename__ = "payout"
    __table_args__ = (
        CheckConstraint(
            "amount_cents > 0",
            name="ck_payout_amount_positive",
        ),
        CheckConstraint(
            "char_length(currency) = 3 AND currency = upper(currency)",
            name="ck_payout_currency_iso3_upper",
        ),
    )

    booking_id: Mapped[int] = mapped_column(
        ForeignKey("booking.id", ondelete="CASCADE"),
        unique=True,
        index=True,
    )
    cleaner_profile_id: Mapped[int] = mapped_column(
        ForeignKey("cleaner_profile.id"),
        index=True,
    )
    status: Mapped[PayoutStatus] = mapped_column(
        SQLAlchemyEnum(
            PayoutStatus,
            name="payout_status",
            native_enum=False,
            values_callable=_enum_values,
        ),
        index=True,
    )
    amount_cents: Mapped[int] = mapped_column(Integer)
    currency: Mapped[str] = mapped_column(String(3), default="USD")
    stripe_transfer_id: Mapped[str | None] = mapped_column(
        String(255), unique=True, index=True, default=None
    )
    paid_at: Mapped[datetime.datetime | None] = mapped_column(
        DateTimeUTC(timezone=True), default=None
    )
    failure_reason: Mapped[str | None] = mapped_column(Text, default=None)

    booking: Mapped[BookingModel] = relationship(
        back_populates="payout",
        lazy="selectin",
    )


class StripeEventModel(IdentityAuditBase):
    __tablename__ = "stripe_event"
    __table_args__ = (
        CheckConstraint(
            "char_length(event_type) > 0",
            name="ck_stripe_event_type_non_empty",
        ),
    )

    stripe_event_id: Mapped[str] = mapped_column(String(255), unique=True, index=True)
    event_type: Mapped[str] = mapped_column(String(255), index=True)
    stripe_account_id: Mapped[str | None] = mapped_column(
        String(255), index=True, default=None
    )
    livemode: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    payload_json: Mapped[dict[str, object]] = mapped_column(JSON)
    processed_at: Mapped[datetime.datetime | None] = mapped_column(
        DateTimeUTC(timezone=True), default=None
    )
    processing_error: Mapped[str | None] = mapped_column(Text, default=None)
