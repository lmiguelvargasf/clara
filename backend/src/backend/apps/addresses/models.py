from enum import StrEnum
from typing import TYPE_CHECKING

from advanced_alchemy.base import IdentityAuditBase
from geoalchemy2 import Geography
from geoalchemy2.elements import WKBElement, WKTElement
from sqlalchemy import (
    Boolean,
    CheckConstraint,
    ForeignKey,
    Index,
    String,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy import (
    Enum as SQLAlchemyEnum,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from backend.apps.mixins import SoftDeleteMixin

if TYPE_CHECKING:
    from backend.apps.users.models import CleanerProfileModel, CustomerProfileModel


def _enum_values(enum_cls: type[StrEnum]) -> list[str]:
    return [item.value for item in enum_cls]


class AddressOwnerKind(StrEnum):
    CUSTOMER_PROFILE = "customer_profile"
    CLEANER_PROFILE = "cleaner_profile"


class AddressLabel(StrEnum):
    HOME = "home"
    WORK = "work"
    OTHER = "other"


class AddressModel(SoftDeleteMixin, IdentityAuditBase):
    __tablename__ = "address"
    __table_args__ = (
        CheckConstraint(
            "char_length(country_code) = 2 AND country_code = upper(country_code)",
            name="ck_address_country_code_iso2_upper",
        ),
        Index(
            "ix_address_location_gist",
            "location",
            postgresql_using="gist",
            postgresql_where=text("location IS NOT NULL"),
        ),
    )

    line1: Mapped[str] = mapped_column(String(255))
    line2: Mapped[str | None] = mapped_column(String(255), default=None)
    line3: Mapped[str | None] = mapped_column(String(255), default=None)
    city: Mapped[str] = mapped_column(String(255))
    state: Mapped[str | None] = mapped_column(String(255), default=None)
    postal_code: Mapped[str | None] = mapped_column(String(32), default=None)
    country_code: Mapped[str] = mapped_column(String(2), default="US")
    formatted: Mapped[str | None] = mapped_column(Text, default=None)
    location: Mapped[WKBElement | WKTElement | None] = mapped_column(
        Geography(geometry_type="POINT", srid=4326, spatial_index=False),
        default=None,
    )

    assignments: Mapped[list[AddressAssignmentModel]] = relationship(
        back_populates="address",
        lazy="selectin",
        passive_deletes=True,
    )


class AddressOwnerModel(IdentityAuditBase):
    __tablename__ = "address_owner"
    __table_args__ = (
        CheckConstraint(
            (
                "(customer_profile_id IS NOT NULL AND cleaner_profile_id IS NULL) OR "
                "(customer_profile_id IS NULL AND cleaner_profile_id IS NOT NULL)"
            ),
            name="ck_address_owner_exactly_one_owner",
        ),
        CheckConstraint(
            (
                "("
                "owner_kind = 'customer_profile' "
                "AND customer_profile_id IS NOT NULL "
                "AND cleaner_profile_id IS NULL"
                ") OR ("
                "owner_kind = 'cleaner_profile' "
                "AND cleaner_profile_id IS NOT NULL "
                "AND customer_profile_id IS NULL"
                ")"
            ),
            name="ck_address_owner_kind_matches_owner_fk",
        ),
    )

    owner_kind: Mapped[AddressOwnerKind] = mapped_column(
        SQLAlchemyEnum(
            AddressOwnerKind,
            name="address_owner_kind",
            native_enum=False,
            values_callable=_enum_values,
        ),
        index=True,
    )
    customer_profile_id: Mapped[int | None] = mapped_column(
        ForeignKey("customer_profile.id", ondelete="CASCADE"),
        unique=True,
        index=True,
        default=None,
    )
    cleaner_profile_id: Mapped[int | None] = mapped_column(
        ForeignKey("cleaner_profile.id", ondelete="CASCADE"),
        unique=True,
        index=True,
        default=None,
    )

    customer_profile: Mapped[CustomerProfileModel | None] = relationship(
        "CustomerProfileModel",
        back_populates="address_owner",
        lazy="selectin",
        passive_deletes=True,
    )
    cleaner_profile: Mapped[CleanerProfileModel | None] = relationship(
        "CleanerProfileModel",
        back_populates="address_owner",
        lazy="selectin",
        passive_deletes=True,
    )
    assignments: Mapped[list[AddressAssignmentModel]] = relationship(
        back_populates="address_owner",
        lazy="selectin",
        cascade="all, delete-orphan",
        single_parent=True,
        passive_deletes=True,
    )


class AddressAssignmentModel(IdentityAuditBase):
    __tablename__ = "address_assignment"
    __table_args__ = (
        UniqueConstraint(
            "address_owner_id",
            "address_id",
            name="uq_address_assignment_owner_address",
        ),
        Index(
            "uq_address_assignment_one_default_per_owner",
            "address_owner_id",
            unique=True,
            postgresql_where=text("is_default"),
        ),
    )

    address_owner_id: Mapped[int] = mapped_column(
        ForeignKey("address_owner.id", ondelete="CASCADE"),
        index=True,
    )
    address_id: Mapped[int] = mapped_column(
        ForeignKey("address.id", ondelete="CASCADE"),
        index=True,
    )
    label: Mapped[AddressLabel] = mapped_column(
        SQLAlchemyEnum(
            AddressLabel,
            name="address_label",
            native_enum=False,
            values_callable=_enum_values,
        ),
        default=AddressLabel.OTHER,
    )
    is_default: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    instructions: Mapped[str | None] = mapped_column(Text, default=None)

    address_owner: Mapped[AddressOwnerModel] = relationship(
        back_populates="assignments",
        lazy="selectin",
    )
    address: Mapped[AddressModel] = relationship(
        back_populates="assignments",
        lazy="selectin",
    )
