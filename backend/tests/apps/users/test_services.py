from decimal import Decimal

import pytest
from sqlalchemy import select

from backend.apps.users.models import (
    CleanerBackgroundCheckStatus,
    CleanerProfileModel,
    CustomerProfileModel,
    CustomerStatus,
    UserType,
)
from backend.apps.users.services import CleanerAverageRatingRangeError, UserService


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

    async with db_sessionmaker() as session:
        cleaner_profile = await session.get(
            CleanerProfileModel, user.cleaner_profile.id
        )
        assert cleaner_profile is not None
        assert cleaner_profile.user_id == user.id
        customer_profile = await session.scalar(
            select(CustomerProfileModel).where(CustomerProfileModel.user_id == user.id)
        )
        assert customer_profile is None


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
