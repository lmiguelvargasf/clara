from decimal import Decimal

import pytest
from asyncpg.exceptions import UniqueViolationError
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from backend.apps.addresses.models import (
    AddressAssignmentModel,
    AddressLabel,
    AddressModel,
    AddressOwnerKind,
    AddressOwnerModel,
)
from backend.apps.users.models import (
    CleanerBackgroundCheckStatus,
    CleanerProfileModel,
    CustomerProfileModel,
    CustomerStatus,
    UserType,
)
from backend.apps.users.services import (
    CleanerAverageRatingRangeError,
    UserAlreadyExistsError,
    UserService,
)


@pytest.mark.asyncio
async def test_create_customer_account_creates_profile(db_sessionmaker) -> None:
    async with db_sessionmaker() as session:
        service = UserService(session)
        user = await service.create_customer_account(
            db_session=session,
            email="customer-service@example.com",
            password="SecurePassword123!",
            first_name="Customer",
            last_name="Service",
        )

    assert user.user_type is UserType.CUSTOMER
    assert user.customer_profile is not None
    assert user.customer_profile.status is CustomerStatus.ACTIVE

    async with db_sessionmaker() as session:
        customer_profile = await session.get(
            CustomerProfileModel, user.customer_profile.id
        )
        assert customer_profile is not None
        assert customer_profile.user_id == user.id
        address_owner = await session.scalar(
            select(AddressOwnerModel).where(
                AddressOwnerModel.customer_profile_id == customer_profile.id
            )
        )
        assert address_owner is not None
        assert address_owner.owner_kind is AddressOwnerKind.CUSTOMER_PROFILE
        cleaner_profile = await session.scalar(
            select(CleanerProfileModel).where(CleanerProfileModel.user_id == user.id)
        )
        assert cleaner_profile is None


@pytest.mark.asyncio
async def test_create_cleaner_account_creates_profile(db_sessionmaker) -> None:
    async with db_sessionmaker() as session:
        service = UserService(session)
        user = await service.create_cleaner_account(
            db_session=session,
            email="cleaner-service@example.com",
            password="SecurePassword123!",
            first_name="Cleaner",
            last_name="Service",
            phone_number="+15555550125",
            background_check_status=CleanerBackgroundCheckStatus.VERIFIED,
            automated_identity_verification_at=None,
            automated_identity_verification_confidence=0.98,
            automated_identity_verification_summary=(
                "Document number matched the uploaded government ID."
            ),
            automated_identity_verification_is_government_identity_document=True,
            automated_identity_verification_document_is_legible=True,
            automated_identity_verification_submitted_identity_number_matches=True,
            automated_identity_verification_detected_identity_document_number=(
                "ID-123"
            ),
            automated_identity_verification_applicant_name_matches=True,
            automated_identity_verification_reasons="number matched\nname matched",
            identity_document_number="ID-123",
            identity_document_picture_url="https://example.com/id-123.png",
            background_check_consent=True,
            average_rating=Decimal("4.75"),
            bio="Reliable and detail-oriented.",
        )

    assert user.user_type is UserType.CLEANER
    assert user.cleaner_profile is not None
    assert user.cleaner_profile.background_check_status is (
        CleanerBackgroundCheckStatus.VERIFIED
    )
    assert user.cleaner_profile.average_rating == Decimal("4.75")
    assert (
        user.cleaner_profile.automated_identity_verification_detected_identity_document_number
        == "ID-123"
    )
    assert user.cleaner_profile.automated_identity_verification_reasons == (
        "number matched\nname matched"
    )

    async with db_sessionmaker() as session:
        cleaner_profile = await session.get(
            CleanerProfileModel, user.cleaner_profile.id
        )
        assert cleaner_profile is not None
        assert cleaner_profile.user_id == user.id
        address_owner = await session.scalar(
            select(AddressOwnerModel).where(
                AddressOwnerModel.cleaner_profile_id == cleaner_profile.id
            )
        )
        assert address_owner is not None
        assert address_owner.owner_kind is AddressOwnerKind.CLEANER_PROFILE
        customer_profile = await session.scalar(
            select(CustomerProfileModel).where(CustomerProfileModel.user_id == user.id)
        )
        assert customer_profile is None
        assert (
            cleaner_profile.automated_identity_verification_is_government_identity_document
            is True
        )
        assert (
            cleaner_profile.automated_identity_verification_document_is_legible is True
        )
        assert (
            cleaner_profile.automated_identity_verification_submitted_identity_number_matches
            is True
        )
        assert (
            cleaner_profile.automated_identity_verification_applicant_name_matches
            is True
        )


@pytest.mark.asyncio
async def test_create_cleaner_account_rejects_out_of_range_average_rating(
    db_sessionmaker,
) -> None:
    async with db_sessionmaker() as session:
        service = UserService(session)
        with pytest.raises(CleanerAverageRatingRangeError):
            await service.create_cleaner_account(
                db_session=session,
                email="bad-rating@example.com",
                password="SecurePassword123!",
                first_name="Bad",
                last_name="Rating",
                phone_number="+15555550126",
                background_check_status=CleanerBackgroundCheckStatus.PENDING,
                identity_document_number="ID-124",
                identity_document_picture_url="https://example.com/id-124.png",
                background_check_consent=True,
                average_rating=Decimal("5.50"),
            )


@pytest.mark.asyncio
async def test_create_customer_account_with_home_address(db_sessionmaker) -> None:
    async with db_sessionmaker() as session:
        service = UserService(session)
        user = await service.create_customer_account_with_home_address(
            db_session=session,
            email="customer-home@example.com",
            password="SecurePassword123!",
            first_name="Customer",
            last_name="Home",
            phone_number="+15555550111",
            address_line1="123 Main St",
            city="San Francisco",
            state="CA",
            postal_code="94110",
            country_code="us",
            formatted="123 Main St, San Francisco, CA 94110",
            home_details="2 bed, 2 bath apartment.",
        )

    assert user.user_type is UserType.CUSTOMER
    assert user.customer_profile is not None

    async with db_sessionmaker() as session:
        profile = await session.get(CustomerProfileModel, user.customer_profile.id)
        assert profile is not None
        assert profile.phone_number == "+15555550111"
        owner = await session.scalar(
            select(AddressOwnerModel).where(
                AddressOwnerModel.customer_profile_id == profile.id
            )
        )
        assert owner is not None
        assignment = await session.scalar(
            select(AddressAssignmentModel).where(
                AddressAssignmentModel.address_owner_id == owner.id
            )
        )
        assert assignment is not None
        assert assignment.label is AddressLabel.HOME
        assert assignment.is_default is True
        assert assignment.instructions == "2 bed, 2 bath apartment."
        address = await session.get(AddressModel, assignment.address_id)
        assert address is not None
        assert address.line1 == "123 Main St"
        assert address.city == "San Francisco"
        assert address.state == "CA"
        assert address.postal_code == "94110"
        assert address.country_code == "US"
        assert address.formatted == "123 Main St, San Francisco, CA 94110"


@pytest.mark.asyncio
async def test_create_customer_account_with_home_address_duplicate_email_rolls_back(
    db_sessionmaker,
) -> None:
    async with db_sessionmaker() as session:
        service = UserService(session)
        await service.create_customer_account_with_home_address(
            db_session=session,
            email="duplicate-home@example.com",
            password="SecurePassword123!",
            first_name="Customer",
            last_name="One",
            phone_number="+15555550112",
            address_line1="100 First St",
            city="San Jose",
            home_details="Single family home.",
        )

    async with db_sessionmaker() as session:
        addresses_before = await session.scalar(
            select(func.count()).select_from(AddressModel)
        )

    async with db_sessionmaker() as session:
        service = UserService(session)
        with pytest.raises(UserAlreadyExistsError):
            await service.create_customer_account_with_home_address(
                db_session=session,
                email="duplicate-home@example.com",
                password="SecurePassword123!",
                first_name="Customer",
                last_name="Two",
                phone_number="+15555550113",
                address_line1="200 Second St",
                city="Oakland",
                home_details="Townhouse.",
            )

    async with db_sessionmaker() as session:
        addresses_after = await session.scalar(
            select(func.count()).select_from(AddressModel)
        )
        assert addresses_after == addresses_before


def test_is_user_email_unique_violation_matches_user_email_constraint() -> None:
    class _OrigError(Exception):
        sqlstate = UniqueViolationError.sqlstate
        constraint_name = "user_email_key"

    exc = IntegrityError(statement="", params=None, orig=_OrigError())

    assert UserService._is_user_email_unique_violation(exc) is True


def test_is_user_email_unique_violation_rejects_other_unique_constraints() -> None:
    class _OrigError(Exception):
        sqlstate = UniqueViolationError.sqlstate
        constraint_name = "ix_customer_profile_user_id"

    exc = IntegrityError(statement="", params=None, orig=_OrigError())

    assert UserService._is_user_email_unique_violation(exc) is False
