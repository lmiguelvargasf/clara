from decimal import Decimal

import pytest
from argon2 import PasswordHasher
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from backend.apps.addresses.models import (
    AddressAssignmentModel,
    AddressLabel,
    AddressModel,
    AddressOwnerKind,
    AddressOwnerModel,
)
from backend.apps.addresses.services import (
    AddressCoordinatePairError,
    AddressCoordinateRangeError,
    AddressService,
)
from backend.apps.users.models import (
    CleanerBackgroundCheckStatus,
    CleanerProfileModel,
    CustomerProfileModel,
    CustomerStatus,
    UserModel,
    UserType,
)


def _build_customer_user(email: str) -> UserModel:
    ph = PasswordHasher()
    user = UserModel(
        email=email,
        password_hash=ph.hash("TestPassword123"),
        first_name="Customer",
        last_name="User",
        user_type=UserType.CUSTOMER,
        is_admin=False,
        is_active=True,
    )
    user.customer_profile = CustomerProfileModel(status=CustomerStatus.ACTIVE)
    return user


def _build_cleaner_user(email: str) -> UserModel:
    ph = PasswordHasher()
    user = UserModel(
        email=email,
        password_hash=ph.hash("TestPassword123"),
        first_name="Cleaner",
        last_name="User",
        user_type=UserType.CLEANER,
        is_admin=False,
        is_active=True,
    )
    user.cleaner_profile = CleanerProfileModel(
        phone_number="+15555550129",
        background_check_status=CleanerBackgroundCheckStatus.VERIFIED,
        identity_document_number="ID-999",
        identity_document_picture_url="https://example.com/id-999.png",
        average_rating=Decimal("4.75"),
        background_check_consent=True,
        bio="Cleaner bio",
    )
    return user


def _build_address(*, line1: str = "123 Main St") -> AddressModel:
    return AddressModel(
        line1=line1,
        city="New York",
        state="NY",
        postal_code="10001",
        country_code="US",
    )


@pytest.mark.asyncio
async def test_address_owner_requires_exactly_one_owner(db_sessionmaker) -> None:
    async with db_sessionmaker() as session:
        session.add(
            AddressOwnerModel(
                owner_kind=AddressOwnerKind.CUSTOMER_PROFILE,
            )
        )
        with pytest.raises(IntegrityError):
            await session.commit()
        await session.rollback()


@pytest.mark.asyncio
async def test_address_owner_kind_must_match_owner_fk(db_sessionmaker) -> None:
    async with db_sessionmaker() as session:
        user = _build_customer_user("address-owner-kind@example.com")
        session.add(user)
        await session.commit()
        await session.refresh(user)
        assert user.customer_profile is not None

        session.add(
            AddressOwnerModel(
                owner_kind=AddressOwnerKind.CLEANER_PROFILE,
                customer_profile_id=user.customer_profile.id,
            )
        )
        with pytest.raises(IntegrityError):
            await session.commit()
        await session.rollback()


@pytest.mark.asyncio
async def test_address_owner_unique_per_profile(db_sessionmaker) -> None:
    async with db_sessionmaker() as session:
        user = _build_customer_user("address-owner-unique@example.com")
        session.add(user)
        await session.commit()
        await session.refresh(user)
        assert user.customer_profile is not None

        session.add(
            AddressOwnerModel(
                owner_kind=AddressOwnerKind.CUSTOMER_PROFILE,
                customer_profile_id=user.customer_profile.id,
            )
        )
        await session.commit()

        session.add(
            AddressOwnerModel(
                owner_kind=AddressOwnerKind.CUSTOMER_PROFILE,
                customer_profile_id=user.customer_profile.id,
            )
        )
        with pytest.raises(IntegrityError):
            await session.commit()
        await session.rollback()


@pytest.mark.asyncio
async def test_address_assignment_unique_owner_address(db_sessionmaker) -> None:
    async with db_sessionmaker() as session:
        user = _build_customer_user("address-assignment-unique@example.com")
        address = _build_address()
        session.add_all([user, address])
        await session.commit()
        await session.refresh(user)
        await session.refresh(address)
        assert user.customer_profile is not None

        owner = AddressOwnerModel(
            owner_kind=AddressOwnerKind.CUSTOMER_PROFILE,
            customer_profile_id=user.customer_profile.id,
        )
        session.add(owner)
        await session.commit()
        await session.refresh(owner)

        session.add(
            AddressAssignmentModel(
                address_owner_id=owner.id,
                address_id=address.id,
                label=AddressLabel.HOME,
            )
        )
        await session.commit()

        session.add(
            AddressAssignmentModel(
                address_owner_id=owner.id,
                address_id=address.id,
                label=AddressLabel.WORK,
            )
        )
        with pytest.raises(IntegrityError):
            await session.commit()
        await session.rollback()


@pytest.mark.asyncio
async def test_address_assignment_one_default_per_owner(db_sessionmaker) -> None:
    async with db_sessionmaker() as session:
        user = _build_customer_user("address-default@example.com")
        address_a = _build_address(line1="123 Main St")
        address_b = _build_address(line1="456 Work Ave")
        session.add_all([user, address_a, address_b])
        await session.commit()
        await session.refresh(user)
        assert user.customer_profile is not None

        owner = AddressOwnerModel(
            owner_kind=AddressOwnerKind.CUSTOMER_PROFILE,
            customer_profile_id=user.customer_profile.id,
        )
        session.add(owner)
        await session.commit()
        await session.refresh(owner)

        session.add_all(
            [
                AddressAssignmentModel(
                    address_owner_id=owner.id,
                    address_id=address_a.id,
                    is_default=True,
                ),
                AddressAssignmentModel(
                    address_owner_id=owner.id,
                    address_id=address_b.id,
                    is_default=True,
                ),
            ]
        )
        with pytest.raises(IntegrityError):
            await session.commit()
        await session.rollback()


@pytest.mark.asyncio
async def test_shared_address_can_be_linked_to_multiple_owners(db_sessionmaker) -> None:
    async with db_sessionmaker() as session:
        customer_user = _build_customer_user("shared-address-customer@example.com")
        cleaner_user = _build_cleaner_user("shared-address-cleaner@example.com")
        address = _build_address(line1="789 Shared Pl")
        session.add_all([customer_user, cleaner_user, address])
        await session.commit()
        await session.refresh(customer_user)
        await session.refresh(cleaner_user)
        assert customer_user.customer_profile is not None
        assert cleaner_user.cleaner_profile is not None

        customer_owner = AddressOwnerModel(
            owner_kind=AddressOwnerKind.CUSTOMER_PROFILE,
            customer_profile_id=customer_user.customer_profile.id,
        )
        cleaner_owner = AddressOwnerModel(
            owner_kind=AddressOwnerKind.CLEANER_PROFILE,
            cleaner_profile_id=cleaner_user.cleaner_profile.id,
        )
        session.add_all([customer_owner, cleaner_owner])
        await session.commit()
        await session.refresh(customer_owner)
        await session.refresh(cleaner_owner)

        session.add_all(
            [
                AddressAssignmentModel(
                    address_owner_id=customer_owner.id,
                    address_id=address.id,
                    label=AddressLabel.HOME,
                ),
                AddressAssignmentModel(
                    address_owner_id=cleaner_owner.id,
                    address_id=address.id,
                    label=AddressLabel.WORK,
                ),
            ]
        )
        await session.commit()

        assignments = await session.scalars(
            select(AddressAssignmentModel).where(
                AddressAssignmentModel.address_id == address.id
            )
        )
        assert len(list(assignments)) == 2


@pytest.mark.asyncio
async def test_deleting_profile_cascades_owner_and_assignments(db_sessionmaker) -> None:
    async with db_sessionmaker() as session:
        user = _build_customer_user("cascade-profile@example.com")
        address = _build_address(line1="101 Cascade Ln")
        session.add_all([user, address])
        await session.commit()
        await session.refresh(user)
        assert user.customer_profile is not None

        owner = AddressOwnerModel(
            owner_kind=AddressOwnerKind.CUSTOMER_PROFILE,
            customer_profile_id=user.customer_profile.id,
        )
        session.add(owner)
        await session.commit()
        await session.refresh(owner)

        assignment = AddressAssignmentModel(
            address_owner_id=owner.id,
            address_id=address.id,
            is_default=True,
        )
        session.add(assignment)
        await session.commit()
        await session.refresh(assignment)
        owner_id = owner.id
        assignment_id = assignment.id

        await session.delete(user.customer_profile)
        await session.commit()

    async with db_sessionmaker() as session:
        assert await session.get(AddressOwnerModel, owner_id) is None
        assert await session.get(AddressAssignmentModel, assignment_id) is None


@pytest.mark.asyncio
async def test_deleting_address_cascades_assignments(db_sessionmaker) -> None:
    async with db_sessionmaker() as session:
        user = _build_customer_user("cascade-address@example.com")
        address = _build_address(line1="202 Cascade Ave")
        session.add_all([user, address])
        await session.commit()
        await session.refresh(user)
        assert user.customer_profile is not None

        owner = AddressOwnerModel(
            owner_kind=AddressOwnerKind.CUSTOMER_PROFILE,
            customer_profile_id=user.customer_profile.id,
        )
        assignment = AddressAssignmentModel(address_owner=owner, address=address)
        session.add_all([owner, assignment])
        await session.commit()
        assignment_id = assignment.id
        address_id = address.id

        await session.delete(address)
        await session.commit()

    async with db_sessionmaker() as session:
        assert await session.get(AddressModel, address_id) is None
        assert await session.get(AddressAssignmentModel, assignment_id) is None


@pytest.mark.asyncio
async def test_soft_delete_address_keeps_assignment(db_sessionmaker) -> None:
    async with db_sessionmaker() as session:
        user = _build_customer_user("soft-delete-address@example.com")
        address = _build_address(line1="303 Soft Delete Rd")
        session.add_all([user, address])
        await session.commit()
        await session.refresh(user)
        assert user.customer_profile is not None

        owner = AddressOwnerModel(
            owner_kind=AddressOwnerKind.CUSTOMER_PROFILE,
            customer_profile_id=user.customer_profile.id,
        )
        assignment = AddressAssignmentModel(address_owner=owner, address=address)
        session.add_all([owner, assignment])
        await session.commit()

        address.soft_delete()
        await session.commit()

        assert await session.get(AddressAssignmentModel, assignment.id) is not None
        refreshed_address = await session.get(AddressModel, address.id)
        assert refreshed_address is not None
        assert refreshed_address.deleted_at is not None


@pytest.mark.asyncio
async def test_address_location_allows_null(db_sessionmaker) -> None:
    async with db_sessionmaker() as session:
        address = _build_address(line1="404 Null Geom St")
        session.add(address)
        await session.commit()
        fetched = await session.get(AddressModel, address.id)
        assert fetched is not None
        assert fetched.location is None


@pytest.mark.asyncio
async def test_address_location_can_store_point_and_query(db_sessionmaker) -> None:
    async with db_sessionmaker() as session:
        service = AddressService(session)
        address = AddressModel(
            line1="505 Geo Ave",
            city="New York",
            state="NY",
            postal_code="10001",
            country_code="US",
            location=service.build_location_from_lat_lng(
                lat=40.7484,
                lng=-73.9857,
            ),
        )
        session.add(address)
        await session.commit()

        is_near = await session.scalar(
            select(
                func.ST_DWithin(
                    AddressModel.location,
                    func.ST_GeogFromText("SRID=4326;POINT(-73.9857 40.7484)"),
                    1.0,
                )
            ).where(AddressModel.id == address.id)
        )
        assert is_near is True


def test_build_location_requires_pair() -> None:
    with pytest.raises(AddressCoordinatePairError):
        AddressService.build_location_from_lat_lng(lat=40.0, lng=None)


def test_build_location_validates_ranges() -> None:
    with pytest.raises(AddressCoordinateRangeError):
        AddressService.build_location_from_lat_lng(lat=91.0, lng=0.0)

    with pytest.raises(AddressCoordinateRangeError):
        AddressService.build_location_from_lat_lng(lat=0.0, lng=181.0)
