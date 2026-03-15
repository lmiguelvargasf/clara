import datetime
from enum import StrEnum
from typing import TYPE_CHECKING

from advanced_alchemy.base import IdentityAuditBase
from sqlalchemy import (
    JSON,
    CheckConstraint,
    Date,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy import (
    Enum as SQLAlchemyEnum,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

if TYPE_CHECKING:
    from backend.apps.payments.models import PaymentModel, PayoutModel
    from backend.apps.users.models import CleanerProfileModel, CustomerProfileModel


def _enum_values(enum_cls: type[StrEnum]) -> list[str]:
    return [item.value for item in enum_cls]


class BookingStatus(StrEnum):
    PENDING_PAYMENT = "pending_payment"
    CONFIRMED = "confirmed"
    COMPLETED = "completed"
    CANCELLED = "cancelled"
    REFUNDED = "refunded"


class BookingModel(IdentityAuditBase):
    __tablename__ = "booking"
    __table_args__ = (
        CheckConstraint(
            "start_hour >= 0 AND start_hour <= 23",
            name="ck_booking_start_hour_range",
        ),
        CheckConstraint(
            "end_hour >= 1 AND end_hour <= 24",
            name="ck_booking_end_hour_range",
        ),
        CheckConstraint(
            "start_hour < end_hour",
            name="ck_booking_hour_order",
        ),
        CheckConstraint(
            "duration_hours > 0",
            name="ck_booking_duration_positive",
        ),
        CheckConstraint(
            "gross_amount_cents > 0",
            name="ck_booking_gross_positive",
        ),
        CheckConstraint(
            "platform_fee_cents >= 0",
            name="ck_booking_platform_fee_non_negative",
        ),
        CheckConstraint(
            "cleaner_payout_cents >= 0",
            name="ck_booking_cleaner_payout_non_negative",
        ),
        CheckConstraint(
            "platform_fee_cents + cleaner_payout_cents = gross_amount_cents",
            name="ck_booking_amount_split_matches_gross",
        ),
        CheckConstraint(
            "char_length(currency) = 3 AND currency = upper(currency)",
            name="ck_booking_currency_iso3_upper",
        ),
        CheckConstraint(
            "char_length(country_code) = 2 AND country_code = upper(country_code)",
            name="ck_booking_country_code_iso2_upper",
        ),
    )

    customer_profile_id: Mapped[int] = mapped_column(
        ForeignKey("customer_profile.id"),
        index=True,
    )
    cleaner_profile_id: Mapped[int] = mapped_column(
        ForeignKey("cleaner_profile.id"),
        index=True,
    )
    service_date: Mapped[datetime.date] = mapped_column(Date, index=True)
    start_hour: Mapped[int] = mapped_column(Integer)
    end_hour: Mapped[int] = mapped_column(Integer)
    duration_hours: Mapped[int] = mapped_column(Integer)
    address_line1: Mapped[str] = mapped_column(String(255))
    address_line2: Mapped[str | None] = mapped_column(String(255), default=None)
    city: Mapped[str] = mapped_column(String(255))
    state: Mapped[str] = mapped_column(String(255))
    postal_code: Mapped[str] = mapped_column(String(32))
    country_code: Mapped[str] = mapped_column(String(2), default="US")
    formatted: Mapped[str | None] = mapped_column(Text, default=None)
    address_instructions: Mapped[str | None] = mapped_column(Text, default=None)
    notes: Mapped[str | None] = mapped_column(Text, default=None)
    cleaning_photo_storage_uri: Mapped[str | None] = mapped_column(
        String(2048), default=None
    )
    cleaning_photo_storage_uris_json: Mapped[list[str] | None] = mapped_column(
        JSON, default=None
    )
    cleaning_estimate_payload_json: Mapped[dict[str, object] | None] = mapped_column(
        JSON, default=None
    )
    mission_brief: Mapped[str | None] = mapped_column(Text, default=None)
    status: Mapped[BookingStatus] = mapped_column(
        SQLAlchemyEnum(
            BookingStatus,
            name="booking_status",
            native_enum=False,
            values_callable=_enum_values,
        ),
        default=BookingStatus.PENDING_PAYMENT,
        index=True,
    )
    currency: Mapped[str] = mapped_column(String(3), default="USD")
    quoted_hourly_rate_cents: Mapped[int] = mapped_column(Integer)
    gross_amount_cents: Mapped[int] = mapped_column(Integer)
    platform_fee_cents: Mapped[int] = mapped_column(Integer)
    cleaner_payout_cents: Mapped[int] = mapped_column(Integer)

    customer_profile: Mapped[CustomerProfileModel] = relationship(lazy="selectin")
    cleaner_profile: Mapped[CleanerProfileModel] = relationship(lazy="selectin")
    slots: Mapped[list[BookingSlotModel]] = relationship(
        back_populates="booking",
        lazy="selectin",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    payment: Mapped[PaymentModel | None] = relationship(
        "PaymentModel",
        back_populates="booking",
        uselist=False,
        lazy="selectin",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    payout: Mapped[PayoutModel | None] = relationship(
        "PayoutModel",
        back_populates="booking",
        uselist=False,
        lazy="selectin",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )


class BookingSlotModel(IdentityAuditBase):
    __tablename__ = "booking_slot"
    __table_args__ = (
        CheckConstraint(
            "hour >= 0 AND hour <= 23",
            name="ck_booking_slot_hour_range",
        ),
        UniqueConstraint(
            "cleaner_profile_id",
            "service_date",
            "hour",
            name="uq_booking_slot_cleaner_date_hour",
        ),
    )

    booking_id: Mapped[int] = mapped_column(
        ForeignKey("booking.id", ondelete="CASCADE"),
        index=True,
    )
    cleaner_profile_id: Mapped[int] = mapped_column(
        ForeignKey("cleaner_profile.id"),
        index=True,
    )
    service_date: Mapped[datetime.date] = mapped_column(Date, index=True)
    hour: Mapped[int] = mapped_column(Integer)

    booking: Mapped[BookingModel] = relationship(
        back_populates="slots",
        lazy="selectin",
    )
