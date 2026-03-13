from decimal import Decimal

import pytest
from argon2 import PasswordHasher
from sqlalchemy.exc import IntegrityError

from backend.apps.users.models import (
    CleanerBackgroundCheckStatus,
    CleanerProfileModel,
    CustomerProfileModel,
    CustomerStatus,
    UserModel,
    UserType,
)


async def test_user_model_create_and_get(db_sessionmaker) -> None:
    async with db_sessionmaker() as session:
        ph = PasswordHasher()
        user = UserModel(
            email="test@example.com",
            password_hash=ph.hash("TestPassword123"),
            first_name="Test",
            last_name="User",
            user_type=UserType.CUSTOMER,
            is_admin=False,
            is_active=True,
        )
        session.add(user)
        await session.commit()
        user_id = user.id

    async with db_sessionmaker() as session:
        fetched = await session.get(UserModel, user_id)

    assert fetched is not None
    assert fetched.id == user_id
    assert fetched.email == "test@example.com"
    assert fetched.user_type is UserType.CUSTOMER


async def test_customer_profile_model_create_and_get(db_sessionmaker) -> None:
    async with db_sessionmaker() as session:
        ph = PasswordHasher()
        user = UserModel(
            email="customer@example.com",
            password_hash=ph.hash("TestPassword123"),
            first_name="Customer",
            last_name="User",
            user_type=UserType.CUSTOMER,
            is_admin=False,
            is_active=True,
        )
        user.customer_profile = CustomerProfileModel(
            phone_number="+15555550123",
            profile_picture_url="https://example.com/customer.png",
            status=CustomerStatus.PENDING,
        )
        session.add(user)
        await session.commit()
        await session.refresh(user)
        user_id = user.id

    async with db_sessionmaker() as session:
        fetched = await session.get(UserModel, user_id)
        assert fetched is not None
        assert fetched.customer_profile is not None
        assert fetched.customer_profile.status is CustomerStatus.PENDING


async def test_cleaner_profile_model_create_and_get(db_sessionmaker) -> None:
    async with db_sessionmaker() as session:
        ph = PasswordHasher()
        user = UserModel(
            email="cleaner@example.com",
            password_hash=ph.hash("TestPassword123"),
            first_name="Cleaner",
            last_name="User",
            user_type=UserType.CLEANER,
            is_admin=False,
            is_active=True,
        )
        user.cleaner_profile = CleanerProfileModel(
            phone_number="+15555550124",
            background_check_status=CleanerBackgroundCheckStatus.VERIFIED,
            automated_identity_verification_confidence=0.99,
            automated_identity_verification_summary=(
                "Document number matched the uploaded government ID."
            ),
            automated_identity_verification_is_government_identity_document=True,
            automated_identity_verification_document_is_legible=True,
            automated_identity_verification_submitted_identity_number_matches=True,
            automated_identity_verification_detected_identity_document_number=(
                "ABC123"
            ),
            automated_identity_verification_applicant_name_matches=True,
            automated_identity_verification_reasons="number matched\nname matched",
            identity_document_number="ABC123",
            identity_document_picture_url="https://example.com/id.png",
            average_rating=Decimal("4.50"),
            background_check_consent=True,
            bio="Experienced cleaner",
        )
        session.add(user)
        await session.commit()
        await session.refresh(user)
        user_id = user.id

    async with db_sessionmaker() as session:
        fetched = await session.get(UserModel, user_id)
        assert fetched is not None
        assert fetched.cleaner_profile is not None
        assert fetched.cleaner_profile.background_check_status is (
            CleanerBackgroundCheckStatus.VERIFIED
        )
        assert fetched.cleaner_profile.average_rating == Decimal("4.50")
        assert (
            fetched.cleaner_profile.automated_identity_verification_detected_identity_document_number
            == "ABC123"
        )
        assert fetched.cleaner_profile.automated_identity_verification_reasons == (
            "number matched\nname matched"
        )


def test_cleaner_profile_identity_column_names_match_existing_schema() -> None:
    submitted_number_matches = CleanerProfileModel.__table__.c[
        "automated_identity_verification_submitted_identity_number_matches"
    ]
    detected_document_number = CleanerProfileModel.__table__.c[
        "automated_identity_verification_detected_identity_document_number"
    ]

    assert submitted_number_matches.name == (
        "automated_identity_verification_submitted_identity_number_matches"
    )
    assert detected_document_number.name == (
        "automated_identity_verification_detected_identity_document_number"
    )


async def test_user_admin_flag_matches_user_type_constraint(db_sessionmaker) -> None:
    async with db_sessionmaker() as session:
        ph = PasswordHasher()
        session.add(
            UserModel(
                email="bad-admin@example.com",
                password_hash=ph.hash("TestPassword123"),
                first_name="Bad",
                last_name="Admin",
                user_type=UserType.CUSTOMER,
                is_admin=True,
                is_active=True,
            )
        )
        with pytest.raises(IntegrityError):
            await session.commit()
        await session.rollback()


async def test_customer_profile_user_id_unique(db_sessionmaker) -> None:
    async with db_sessionmaker() as session:
        ph = PasswordHasher()
        user = UserModel(
            email="unique-profile@example.com",
            password_hash=ph.hash("TestPassword123"),
            first_name="Unique",
            last_name="Profile",
            user_type=UserType.CUSTOMER,
            is_admin=False,
            is_active=True,
        )
        user.customer_profile = CustomerProfileModel(status=CustomerStatus.ACTIVE)
        session.add(user)
        await session.commit()
        await session.refresh(user)

        session.add(
            CustomerProfileModel(
                user_id=user.id,
                status=CustomerStatus.ACTIVE,
            )
        )
        with pytest.raises(IntegrityError):
            await session.commit()
        await session.rollback()
