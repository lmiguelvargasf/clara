import pytest
from litestar import Litestar
from litestar.status_codes import (
    HTTP_200_OK,
    HTTP_201_CREATED,
    HTTP_400_BAD_REQUEST,
    HTTP_403_FORBIDDEN,
    HTTP_404_NOT_FOUND,
    HTTP_409_CONFLICT,
)
from litestar.testing import AsyncTestClient

from backend.apps.addresses.models import AddressLabel
from backend.apps.addresses.services import AddressConflictError, AddressService
from backend.apps.users.models import UserModel, UserType
from backend.auth.jwt import jwt_auth

pytestmark = pytest.mark.integration


async def test_rest_list_my_saved_addresses_returns_customer_assignments(
    rest_client: AsyncTestClient[Litestar],
    db_sessionmaker,
    create_user,
) -> None:
    user = await create_user(email="customer-addresses@example.com")
    token = jwt_auth.create_token(identifier=str(user.id))

    async with db_sessionmaker() as session:
        db_user = await session.get(UserModel, user.id)
        assert db_user is not None
        assert db_user.customer_profile is not None
        service = AddressService(session)
        first_assignment = await service.create_customer_profile_address(
            customer_profile_id=db_user.customer_profile.id,
            label=AddressLabel.HOME,
            line1="123 Main St",
            line2=None,
            city="New York",
            state="NY",
            postal_code="10001",
            country_code="US",
            formatted=None,
            instructions="Use the side entrance.",
            is_default=False,
        )
        second_assignment = await service.create_customer_profile_address(
            customer_profile_id=db_user.customer_profile.id,
            label=AddressLabel.WORK,
            line1="500 Market St",
            line2="Suite 200",
            city="New York",
            state="NY",
            postal_code="10002",
            country_code="US",
            formatted=None,
            instructions=None,
            is_default=True,
        )

    response = await rest_client.get(
        "/api/addresses/me",
        headers={"Authorization": f"Bearer {token}"},
    )

    assert response.status_code == HTTP_200_OK
    assert response.json() == [
        {
            "assignment_id": second_assignment.id,
            "label": "work",
            "is_default": True,
            "address_line1": "500 Market St",
            "address_line2": "Suite 200",
            "city": "New York",
            "state": "NY",
            "postal_code": "10002",
            "country_code": "US",
            "formatted": None,
            "address_instructions": None,
        },
        {
            "assignment_id": first_assignment.id,
            "label": "home",
            "is_default": False,
            "address_line1": "123 Main St",
            "address_line2": None,
            "city": "New York",
            "state": "NY",
            "postal_code": "10001",
            "country_code": "US",
            "formatted": None,
            "address_instructions": "Use the side entrance.",
        },
    ]


async def test_rest_create_my_saved_address_creates_default_first_address(
    rest_client: AsyncTestClient[Litestar],
    create_user,
) -> None:
    user = await create_user(email="create-address@example.com")
    token = jwt_auth.create_token(identifier=str(user.id))

    response = await rest_client.post(
        "/api/addresses/me",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "label": "home",
            "address_line1": "123 Main St",
            "city": "New York",
            "state": "NY",
            "postal_code": "10001",
            "country_code": "us",
            "address_instructions": "Buzz apartment 5B.",
        },
    )

    assert response.status_code == HTTP_201_CREATED
    payload = response.json()
    assert payload == {
        "assignment_id": payload["assignment_id"],
        "label": "home",
        "is_default": True,
        "address_line1": "123 Main St",
        "address_line2": None,
        "city": "New York",
        "state": "NY",
        "postal_code": "10001",
        "country_code": "US",
        "formatted": None,
        "address_instructions": "Buzz apartment 5B.",
    }


async def test_rest_create_my_saved_address_rejects_invalid_country_code(
    rest_client: AsyncTestClient[Litestar],
    create_user,
) -> None:
    user = await create_user(email="create-address-invalid-country@example.com")
    token = jwt_auth.create_token(identifier=str(user.id))

    response = await rest_client.post(
        "/api/addresses/me",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "label": "home",
            "address_line1": "123 Main St",
            "city": "New York",
            "state": "NY",
            "postal_code": "10001",
            "country_code": "USA",
        },
    )

    assert response.status_code == HTTP_400_BAD_REQUEST
    assert response.json() == {
        "status_code": HTTP_400_BAD_REQUEST,
        "detail": "country_code must be a two-letter ISO country code.",
    }


async def test_rest_create_my_saved_address_maps_address_conflicts_to_409(
    rest_client: AsyncTestClient[Litestar],
    create_user,
    monkeypatch,
) -> None:
    user = await create_user(email="create-address-conflict@example.com")
    token = jwt_auth.create_token(identifier=str(user.id))

    async def raise_conflict(*args, **kwargs):
        _ = (args, kwargs)
        raise AddressConflictError

    monkeypatch.setattr(
        AddressService,
        "create_customer_profile_address",
        raise_conflict,
    )

    response = await rest_client.post(
        "/api/addresses/me",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "label": "home",
            "address_line1": "123 Main St",
            "city": "New York",
            "state": "NY",
            "postal_code": "10001",
            "country_code": "US",
        },
    )

    assert response.status_code == HTTP_409_CONFLICT
    assert response.json() == {
        "status_code": HTTP_409_CONFLICT,
        "detail": "Saved address could not be saved because another change conflicted.",
    }


async def test_rest_update_my_saved_address_updates_existing_assignment(
    rest_client: AsyncTestClient[Litestar],
    db_sessionmaker,
    create_user,
) -> None:
    user = await create_user(email="update-address@example.com")
    token = jwt_auth.create_token(identifier=str(user.id))

    async with db_sessionmaker() as session:
        db_user = await session.get(UserModel, user.id)
        assert db_user is not None
        assert db_user.customer_profile is not None
        service = AddressService(session)
        first_assignment = await service.create_customer_profile_address(
            customer_profile_id=db_user.customer_profile.id,
            label=AddressLabel.HOME,
            line1="123 Main St",
            line2=None,
            city="New York",
            state="NY",
            postal_code="10001",
            country_code="US",
            formatted=None,
            instructions="Use the side entrance.",
            is_default=True,
        )
        second_assignment = await service.create_customer_profile_address(
            customer_profile_id=db_user.customer_profile.id,
            label=AddressLabel.WORK,
            line1="500 Market St",
            line2="Suite 200",
            city="New York",
            state="NY",
            postal_code="10002",
            country_code="US",
            formatted=None,
            instructions=None,
            is_default=False,
        )

    response = await rest_client.patch(
        f"/api/addresses/me/{second_assignment.id}",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "label": "other",
            "address_line1": "88 Broadway",
            "address_line2": "Floor 8",
            "city": "Brooklyn",
            "state": "NY",
            "postal_code": "11201",
            "country_code": "us",
            "address_instructions": "Check in at the front desk.",
            "is_default": True,
        },
    )

    assert response.status_code == HTTP_200_OK
    assert response.json() == {
        "assignment_id": second_assignment.id,
        "label": "other",
        "is_default": True,
        "address_line1": "88 Broadway",
        "address_line2": "Floor 8",
        "city": "Brooklyn",
        "state": "NY",
        "postal_code": "11201",
        "country_code": "US",
        "formatted": None,
        "address_instructions": "Check in at the front desk.",
    }

    async with db_sessionmaker() as session:
        refreshed_user = await session.get(UserModel, user.id)
        assert refreshed_user is not None
        assert refreshed_user.customer_profile is not None
        assignments = await AddressService(session).list_customer_profile_assignments(
            customer_profile_id=refreshed_user.customer_profile.id
        )

    assert [(assignment.id, assignment.is_default) for assignment in assignments] == [
        (second_assignment.id, True),
        (first_assignment.id, False),
    ]


async def test_rest_update_my_saved_address_maps_address_conflicts_to_409(
    rest_client: AsyncTestClient[Litestar],
    db_sessionmaker,
    create_user,
    monkeypatch,
) -> None:
    user = await create_user(email="update-address-conflict@example.com")
    token = jwt_auth.create_token(identifier=str(user.id))

    async with db_sessionmaker() as session:
        db_user = await session.get(UserModel, user.id)
        assert db_user is not None
        assert db_user.customer_profile is not None
        assignment = await AddressService(session).create_customer_profile_address(
            customer_profile_id=db_user.customer_profile.id,
            label=AddressLabel.HOME,
            line1="123 Main St",
            line2=None,
            city="New York",
            state="NY",
            postal_code="10001",
            country_code="US",
            formatted=None,
            instructions=None,
            is_default=True,
        )

    async def raise_conflict(*args, **kwargs):
        _ = (args, kwargs)
        raise AddressConflictError

    monkeypatch.setattr(
        AddressService,
        "update_customer_profile_address",
        raise_conflict,
    )

    response = await rest_client.patch(
        f"/api/addresses/me/{assignment.id}",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "label": "home",
            "address_line1": "123 Main St",
            "city": "New York",
            "state": "NY",
            "postal_code": "10001",
            "country_code": "US",
            "is_default": True,
        },
    )

    assert response.status_code == HTTP_409_CONFLICT
    assert response.json() == {
        "status_code": HTTP_409_CONFLICT,
        "detail": "Saved address could not be saved because another change conflicted.",
    }


async def test_rest_update_my_saved_address_hides_other_customer_assignment(
    rest_client: AsyncTestClient[Litestar],
    db_sessionmaker,
    create_user,
) -> None:
    owner = await create_user(email="owner-address@example.com")
    other_customer = await create_user(email="other-address@example.com")
    token = jwt_auth.create_token(identifier=str(other_customer.id))

    async with db_sessionmaker() as session:
        db_user = await session.get(UserModel, owner.id)
        assert db_user is not None
        assert db_user.customer_profile is not None
        assignment = await AddressService(session).create_customer_profile_address(
            customer_profile_id=db_user.customer_profile.id,
            label=AddressLabel.HOME,
            line1="123 Main St",
            line2=None,
            city="New York",
            state="NY",
            postal_code="10001",
            country_code="US",
            formatted=None,
            instructions=None,
            is_default=True,
        )

    response = await rest_client.patch(
        f"/api/addresses/me/{assignment.id}",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "label": "home",
            "address_line1": "500 Market St",
            "city": "New York",
            "state": "NY",
            "postal_code": "10002",
            "country_code": "US",
            "is_default": True,
        },
    )

    assert response.status_code == HTTP_404_NOT_FOUND
    assert response.json() == {
        "status_code": HTTP_404_NOT_FOUND,
        "detail": f"Address assignment not found: {assignment.id}",
    }


async def test_rest_saved_addresses_forbid_cleaner_accounts(
    rest_client: AsyncTestClient[Litestar],
    create_user,
) -> None:
    cleaner = await create_user(
        email="cleaner-addresses@example.com",
        user_type=UserType.CLEANER,
    )
    token = jwt_auth.create_token(identifier=str(cleaner.id))

    response = await rest_client.get(
        "/api/addresses/me",
        headers={"Authorization": f"Bearer {token}"},
    )

    assert response.status_code == HTTP_403_FORBIDDEN
    assert response.json() == {
        "status_code": HTTP_403_FORBIDDEN,
        "detail": "Saved addresses are only available to customers.",
    }
