import datetime
from decimal import Decimal
from enum import StrEnum
from typing import TYPE_CHECKING

from advanced_alchemy.base import IdentityAuditBase
from advanced_alchemy.types import DateTimeUTC
from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Float,
    ForeignKey,
    Numeric,
    String,
    Text,
)
from sqlalchemy import (
    Enum as SQLAlchemyEnum,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from backend.apps.mixins import SoftDeleteMixin

if TYPE_CHECKING:
    from backend.apps.addresses.models import AddressAssignmentModel, AddressOwnerModel
    from backend.apps.availability.models import (
        AvailabilityOverrideModel,
        WeeklyScheduleModel,
    )


class UserType(StrEnum):
    ADMIN = "admin"
    CUSTOMER = "customer"
    CLEANER = "cleaner"


class CustomerStatus(StrEnum):
    ACTIVE = "active"
    PENDING = "pending"
    SUSPENDED = "suspended"
    CLOSED = "closed"


class CleanerBackgroundCheckStatus(StrEnum):
    VERIFIED = "verified"
    PENDING = "pending"
    REJECTED = "rejected"


def _enum_values(enum_cls: type[StrEnum]) -> list[str]:
    return [item.value for item in enum_cls]


class UserModel(SoftDeleteMixin, IdentityAuditBase):
    __tablename__ = "user"
    __table_args__ = (
        CheckConstraint(
            "is_admin = (user_type = 'admin')",
            name="ck_user_is_admin_matches_user_type",
        ),
    )

    email: Mapped[str] = mapped_column(String(255), unique=True, index=True)
    password_hash: Mapped[str] = mapped_column(String(255))

    first_name: Mapped[str] = mapped_column(String(255))
    last_name: Mapped[str] = mapped_column(String(255))

    user_type: Mapped[UserType] = mapped_column(
        SQLAlchemyEnum(
            UserType,
            name="user_type",
            native_enum=False,
            values_callable=_enum_values,
        ),
        default=UserType.CUSTOMER,
        index=True,
    )
    is_admin: Mapped[bool] = mapped_column(Boolean, default=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)

    last_login_at: Mapped[datetime.datetime | None] = mapped_column(
        DateTimeUTC(timezone=True), default=None
    )
    customer_profile: Mapped[CustomerProfileModel | None] = relationship(
        back_populates="user",
        uselist=False,
        lazy="selectin",
        cascade="all, delete-orphan",
        single_parent=True,
    )
    cleaner_profile: Mapped[CleanerProfileModel | None] = relationship(
        back_populates="user",
        uselist=False,
        lazy="selectin",
        cascade="all, delete-orphan",
        single_parent=True,
    )

    @property
    def phone_number(self) -> str | None:
        if self.user_type is UserType.CLEANER:
            return self.cleaner_profile.phone_number if self.cleaner_profile else None
        if self.user_type is UserType.CUSTOMER:
            return self.customer_profile.phone_number if self.customer_profile else None
        return None

    @property
    def bio(self) -> str | None:
        return self.cleaner_profile.bio if self.cleaner_profile else None

    @property
    def profile_picture_url(self) -> str | None:
        if self.user_type is UserType.CLEANER:
            return (
                self.cleaner_profile.profile_picture_url
                if self.cleaner_profile
                else None
            )
        if self.user_type is UserType.CUSTOMER:
            return (
                self.customer_profile.profile_picture_url
                if self.customer_profile
                else None
            )
        return None


class CustomerProfileModel(IdentityAuditBase):
    __tablename__ = "customer_profile"

    user_id: Mapped[int] = mapped_column(ForeignKey("user.id"), unique=True, index=True)
    phone_number: Mapped[str | None] = mapped_column(String(32), default=None)
    profile_picture_url: Mapped[str | None] = mapped_column(String(2048), default=None)
    stripe_customer_id: Mapped[str | None] = mapped_column(
        String(255), unique=True, index=True, default=None
    )
    status: Mapped[CustomerStatus] = mapped_column(
        SQLAlchemyEnum(
            CustomerStatus,
            name="customer_status",
            native_enum=False,
            values_callable=_enum_values,
        ),
        default=CustomerStatus.ACTIVE,
        index=True,
    )

    user: Mapped[UserModel] = relationship(
        back_populates="customer_profile", lazy="selectin"
    )
    address_owner: Mapped[AddressOwnerModel | None] = relationship(
        "AddressOwnerModel",
        back_populates="customer_profile",
        uselist=False,
        lazy="selectin",
        cascade="all, delete-orphan",
        single_parent=True,
        passive_deletes=True,
    )

    @property
    def address_assignments(self) -> list[AddressAssignmentModel]:
        if self.address_owner is None:
            return []
        return list(self.address_owner.assignments)


class CleanerProfileModel(IdentityAuditBase):
    __tablename__ = "cleaner_profile"
    __table_args__ = (
        CheckConstraint(
            "average_rating IS NULL OR (average_rating >= 0 AND average_rating <= 5)",
            name="ck_cleaner_profile_average_rating_range",
        ),
        CheckConstraint(
            "hourly_rate_cents IS NULL OR hourly_rate_cents > 0",
            name="ck_cleaner_profile_hourly_rate_positive",
        ),
        CheckConstraint(
            "char_length(currency) = 3 AND currency = upper(currency)",
            name="ck_cleaner_profile_currency_iso3_upper",
        ),
    )

    user_id: Mapped[int] = mapped_column(ForeignKey("user.id"), unique=True, index=True)
    phone_number: Mapped[str] = mapped_column(String(32))
    profile_picture_url: Mapped[str | None] = mapped_column(String(2048), default=None)
    background_check_status: Mapped[CleanerBackgroundCheckStatus] = mapped_column(
        SQLAlchemyEnum(
            CleanerBackgroundCheckStatus,
            name="cleaner_background_check_status",
            native_enum=False,
            values_callable=_enum_values,
        ),
        index=True,
    )
    automated_identity_verification_at: Mapped[datetime.datetime | None] = (
        mapped_column(DateTimeUTC(timezone=True), default=None)
    )
    automated_identity_verification_confidence: Mapped[float | None] = mapped_column(
        Float, default=None
    )
    automated_identity_verification_summary: Mapped[str | None] = mapped_column(
        Text, default=None
    )
    automated_identity_verification_is_government_identity_document: Mapped[
        bool | None
    ] = mapped_column(Boolean, default=None)
    automated_identity_verification_document_is_legible: Mapped[bool | None] = (
        mapped_column(Boolean, default=None)
    )
    automated_identity_verification_submitted_identity_number_matches: Mapped[
        bool | None
    ] = mapped_column(
        "automated_identity_verification_submitted_identity_number_match",
        Boolean,
        default=None,
    )
    automated_identity_verification_detected_identity_document_number: Mapped[
        str | None
    ] = mapped_column(
        "automated_identity_verification_detected_identity_document_numb",
        String(128),
        default=None,
    )
    automated_identity_verification_applicant_name_matches: Mapped[bool | None] = (
        mapped_column(Boolean, default=None)
    )
    automated_identity_verification_reasons: Mapped[str | None] = mapped_column(
        Text, default=None
    )
    identity_document_number: Mapped[str] = mapped_column(String(128))
    identity_document_picture_url: Mapped[str] = mapped_column(String(2048))
    average_rating: Mapped[Decimal | None] = mapped_column(Numeric(3, 2), default=None)
    background_check_consent: Mapped[bool] = mapped_column(Boolean)
    bio: Mapped[str | None] = mapped_column(Text, default=None)
    hourly_rate_cents: Mapped[int | None] = mapped_column(default=None)
    currency: Mapped[str] = mapped_column(String(3), default="USD")
    stripe_account_id: Mapped[str | None] = mapped_column(
        String(255), unique=True, index=True, default=None
    )
    stripe_charges_enabled: Mapped[bool] = mapped_column(
        Boolean, default=False, nullable=False
    )
    stripe_payouts_enabled: Mapped[bool] = mapped_column(
        Boolean, default=False, nullable=False
    )

    user: Mapped[UserModel] = relationship(
        back_populates="cleaner_profile", lazy="selectin"
    )
    address_owner: Mapped[AddressOwnerModel | None] = relationship(
        "AddressOwnerModel",
        back_populates="cleaner_profile",
        uselist=False,
        lazy="selectin",
        cascade="all, delete-orphan",
        single_parent=True,
        passive_deletes=True,
    )
    weekly_schedules: Mapped[list[WeeklyScheduleModel]] = relationship(
        "WeeklyScheduleModel",
        back_populates="cleaner_profile",
        lazy="selectin",
        cascade="all, delete-orphan",
        single_parent=True,
        passive_deletes=True,
    )
    availability_overrides: Mapped[list[AvailabilityOverrideModel]] = relationship(
        "AvailabilityOverrideModel",
        back_populates="cleaner_profile",
        lazy="selectin",
        cascade="all, delete-orphan",
        single_parent=True,
        passive_deletes=True,
    )

    @property
    def address_assignments(self) -> list[AddressAssignmentModel]:
        if self.address_owner is None:
            return []
        return list(self.address_owner.assignments)
