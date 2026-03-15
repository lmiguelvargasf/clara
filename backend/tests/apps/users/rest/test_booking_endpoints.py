import datetime

import pytest
from litestar import Litestar
from litestar.status_codes import HTTP_200_OK, HTTP_403_FORBIDDEN, HTTP_404_NOT_FOUND
from litestar.testing import AsyncTestClient

from backend.apps.bookings.controllers import BookingController
from backend.apps.bookings.models import BookingModel, BookingStatus
from backend.apps.payments.models import PaymentModel, PaymentStatus
from backend.apps.users.models import UserType
from backend.auth.jwt import jwt_auth

pytestmark = pytest.mark.integration


class _FakeBookingPhotoStorage:
    async def read_photo(self, storage_uri: str) -> tuple[bytes, str]:
        assert storage_uri == "file:///tmp/private-booking-photo.png"
        return (b"private-photo-bytes", "image/png")


async def test_customer_can_list_their_bookings(
    rest_client: AsyncTestClient[Litestar],
    db_sessionmaker,
    create_user,
) -> None:
    customer = await create_user(email="customer-bookings@example.com")
    cleaner = await create_user(
        email="cleaner-bookings@example.com",
        user_type=UserType.CLEANER,
    )
    assert customer.customer_profile is not None
    assert cleaner.cleaner_profile is not None
    token = jwt_auth.create_token(identifier=str(customer.id))

    async with db_sessionmaker() as session:
        newest_booking = BookingModel(
            customer_profile_id=customer.customer_profile.id,
            cleaner_profile_id=cleaner.cleaner_profile.id,
            service_date=datetime.date(2026, 3, 20),
            start_hour=12,
            end_hour=15,
            duration_hours=3,
            address_line1="500 Market St",
            address_line2="Suite 200",
            city="San Francisco",
            state="CA",
            postal_code="94110",
            country_code="US",
            formatted=None,
            address_instructions="Front desk can let cleaners in.",
            notes="Focus on the kitchen.",
            status=BookingStatus.CONFIRMED,
            currency="USD",
            quoted_hourly_rate_cents=5000,
            gross_amount_cents=15000,
            platform_fee_cents=3000,
            cleaner_payout_cents=12000,
        )
        oldest_booking = BookingModel(
            customer_profile_id=customer.customer_profile.id,
            cleaner_profile_id=cleaner.cleaner_profile.id,
            service_date=datetime.date(2026, 3, 10),
            start_hour=9,
            end_hour=11,
            duration_hours=2,
            address_line1="123 Main St",
            address_line2=None,
            city="San Francisco",
            state="CA",
            postal_code="94107",
            country_code="US",
            formatted=None,
            address_instructions=None,
            notes=None,
            status=BookingStatus.PENDING_PAYMENT,
            currency="USD",
            quoted_hourly_rate_cents=4500,
            gross_amount_cents=9000,
            platform_fee_cents=1800,
            cleaner_payout_cents=7200,
        )
        session.add_all(
            [
                newest_booking,
                oldest_booking,
                PaymentModel(
                    booking=newest_booking,
                    status=PaymentStatus.SUCCEEDED,
                    amount_cents=15000,
                    currency="USD",
                ),
                PaymentModel(
                    booking=oldest_booking,
                    status=PaymentStatus.PENDING,
                    amount_cents=9000,
                    currency="USD",
                ),
            ]
        )
        await session.commit()

    response = await rest_client.get(
        "/api/bookings/me",
        headers={"Authorization": f"Bearer {token}"},
    )

    assert response.status_code == HTTP_200_OK
    assert response.json() == [
        {
            "id": newest_booking.id,
            "status": "confirmed",
            "service_date": "2026-03-20",
            "start_hour": 12,
            "end_hour": 15,
            "duration_hours": 3,
            "currency": "USD",
            "quoted_hourly_rate_cents": 5000,
            "gross_amount_cents": 15000,
            "platform_fee_cents": 3000,
            "cleaner_payout_cents": 12000,
            "notes": "Focus on the kitchen.",
            "mission_brief": None,
            "cleaning_estimate": None,
            "has_private_photo": False,
            "address": {
                "address_line1": "500 Market St",
                "address_line2": "Suite 200",
                "city": "San Francisco",
                "state": "CA",
                "postal_code": "94110",
                "country_code": "US",
                "formatted": None,
                "address_instructions": "Front desk can let cleaners in.",
            },
            "cleaner": {
                "cleaner_id": cleaner.cleaner_profile.id,
                "first_name": cleaner.first_name,
                "last_name": cleaner.last_name,
                "profile_picture_url": cleaner.cleaner_profile.profile_picture_url,
            },
            "payment_status": "succeeded",
            "payout_status": None,
        },
        {
            "id": oldest_booking.id,
            "status": "pending_payment",
            "service_date": "2026-03-10",
            "start_hour": 9,
            "end_hour": 11,
            "duration_hours": 2,
            "currency": "USD",
            "quoted_hourly_rate_cents": 4500,
            "gross_amount_cents": 9000,
            "platform_fee_cents": 1800,
            "cleaner_payout_cents": 7200,
            "notes": None,
            "mission_brief": None,
            "cleaning_estimate": None,
            "has_private_photo": False,
            "address": {
                "address_line1": "123 Main St",
                "address_line2": None,
                "city": "San Francisco",
                "state": "CA",
                "postal_code": "94107",
                "country_code": "US",
                "formatted": None,
                "address_instructions": None,
            },
            "cleaner": {
                "cleaner_id": cleaner.cleaner_profile.id,
                "first_name": cleaner.first_name,
                "last_name": cleaner.last_name,
                "profile_picture_url": cleaner.cleaner_profile.profile_picture_url,
            },
            "payment_status": "pending",
            "payout_status": None,
        },
    ]


async def test_cleaner_cannot_list_customer_bookings(
    rest_client: AsyncTestClient[Litestar],
    create_user,
) -> None:
    cleaner = await create_user(
        email="cleaner-no-customer-list@example.com",
        user_type=UserType.CLEANER,
    )
    token = jwt_auth.create_token(identifier=str(cleaner.id))

    response = await rest_client.get(
        "/api/bookings/me",
        headers={"Authorization": f"Bearer {token}"},
    )

    assert response.status_code == HTTP_403_FORBIDDEN
    assert response.json() == {
        "status_code": HTTP_403_FORBIDDEN,
        "detail": "Booking is only available for customer accounts.",
    }


async def test_cleaner_can_get_assigned_booking_details(
    rest_client: AsyncTestClient[Litestar],
    db_sessionmaker,
    create_user,
) -> None:
    customer = await create_user(email="assigned-booking-customer@example.com")
    cleaner = await create_user(
        email="assigned-booking-cleaner@example.com",
        user_type=UserType.CLEANER,
    )
    assert customer.customer_profile is not None
    assert cleaner.cleaner_profile is not None
    token = jwt_auth.create_token(identifier=str(cleaner.id))

    async with db_sessionmaker() as session:
        booking = BookingModel(
            customer_profile_id=customer.customer_profile.id,
            cleaner_profile_id=cleaner.cleaner_profile.id,
            service_date=datetime.date(2026, 3, 22),
            start_hour=10,
            end_hour=13,
            duration_hours=3,
            address_line1="890 Valencia St",
            address_line2="Unit 4",
            city="San Francisco",
            state="CA",
            postal_code="94110",
            country_code="US",
            formatted=None,
            address_instructions="Call from the lobby on arrival.",
            notes="Please bring supplies for wood floors.",
            status=BookingStatus.CONFIRMED,
            currency="USD",
            quoted_hourly_rate_cents=5200,
            gross_amount_cents=15600,
            platform_fee_cents=3120,
            cleaner_payout_cents=12480,
        )
        session.add_all(
            [
                booking,
                PaymentModel(
                    booking=booking,
                    status=PaymentStatus.SUCCEEDED,
                    amount_cents=15600,
                    currency="USD",
                ),
            ]
        )
        await session.commit()

    response = await rest_client.get(
        f"/api/bookings/assigned/{booking.id}",
        headers={"Authorization": f"Bearer {token}"},
    )

    assert response.status_code == HTTP_200_OK
    assert response.json() == {
        "id": booking.id,
        "status": "confirmed",
        "service_date": "2026-03-22",
        "start_hour": 10,
        "end_hour": 13,
        "duration_hours": 3,
        "currency": "USD",
        "quoted_hourly_rate_cents": 5200,
        "gross_amount_cents": 15600,
        "platform_fee_cents": 3120,
        "cleaner_payout_cents": 12480,
        "notes": "Please bring supplies for wood floors.",
        "mission_brief": None,
        "address": {
            "address_line1": "890 Valencia St",
            "address_line2": "Unit 4",
            "city": "San Francisco",
            "state": "CA",
            "postal_code": "94110",
            "country_code": "US",
            "formatted": None,
            "address_instructions": "Call from the lobby on arrival.",
        },
        "customer": {
            "customer_id": customer.customer_profile.id,
            "first_name": customer.first_name,
            "last_name": customer.last_name,
            "email": customer.email,
            "profile_picture_url": customer.profile_picture_url,
        },
        "payment_status": "succeeded",
        "payout_status": None,
    }


async def test_customer_cannot_get_assigned_booking_details(
    rest_client: AsyncTestClient[Litestar],
    db_sessionmaker,
    create_user,
) -> None:
    customer = await create_user(email="customer-assigned-booking@example.com")
    cleaner = await create_user(
        email="other-cleaner-assigned-booking@example.com",
        user_type=UserType.CLEANER,
    )
    assert customer.customer_profile is not None
    assert cleaner.cleaner_profile is not None
    token = jwt_auth.create_token(identifier=str(customer.id))

    async with db_sessionmaker() as session:
        booking = BookingModel(
            customer_profile_id=customer.customer_profile.id,
            cleaner_profile_id=cleaner.cleaner_profile.id,
            service_date=datetime.date(2026, 3, 25),
            start_hour=8,
            end_hour=10,
            duration_hours=2,
            address_line1="10 Mission St",
            address_line2=None,
            city="San Francisco",
            state="CA",
            postal_code="94105",
            country_code="US",
            formatted=None,
            address_instructions=None,
            notes="Customer account should not see cleaner details here.",
            status=BookingStatus.CONFIRMED,
            currency="USD",
            quoted_hourly_rate_cents=5000,
            gross_amount_cents=10000,
            platform_fee_cents=2000,
            cleaner_payout_cents=8000,
        )
        session.add(booking)
        await session.commit()

    response = await rest_client.get(
        f"/api/bookings/assigned/{booking.id}",
        headers={"Authorization": f"Bearer {token}"},
    )

    assert response.status_code == HTTP_403_FORBIDDEN
    assert response.json() == {
        "status_code": HTTP_403_FORBIDDEN,
        "detail": "Assigned bookings are only available for cleaner accounts.",
    }


async def test_cleaner_gets_not_found_for_unassigned_booking(
    rest_client: AsyncTestClient[Litestar],
    db_sessionmaker,
    create_user,
) -> None:
    customer = await create_user(email="booking-detail-customer@example.com")
    assigned_cleaner = await create_user(
        email="assigned-cleaner@example.com",
        user_type=UserType.CLEANER,
    )
    different_cleaner = await create_user(
        email="different-cleaner@example.com",
        user_type=UserType.CLEANER,
    )
    assert customer.customer_profile is not None
    assert assigned_cleaner.cleaner_profile is not None
    assert different_cleaner.cleaner_profile is not None
    token = jwt_auth.create_token(identifier=str(different_cleaner.id))

    async with db_sessionmaker() as session:
        booking = BookingModel(
            customer_profile_id=customer.customer_profile.id,
            cleaner_profile_id=assigned_cleaner.cleaner_profile.id,
            service_date=datetime.date(2026, 3, 27),
            start_hour=14,
            end_hour=16,
            duration_hours=2,
            address_line1="77 Howard St",
            address_line2=None,
            city="San Francisco",
            state="CA",
            postal_code="94105",
            country_code="US",
            formatted=None,
            address_instructions=None,
            notes=None,
            status=BookingStatus.CONFIRMED,
            currency="USD",
            quoted_hourly_rate_cents=5000,
            gross_amount_cents=10000,
            platform_fee_cents=2000,
            cleaner_payout_cents=8000,
        )
        session.add(booking)
        await session.commit()

    response = await rest_client.get(
        f"/api/bookings/assigned/{booking.id}",
        headers={"Authorization": f"Bearer {token}"},
    )

    assert response.status_code == HTTP_404_NOT_FOUND
    assert response.json() == {
        "status_code": HTTP_404_NOT_FOUND,
        "detail": f"Booking not found: {booking.id}.",
    }


async def test_customer_can_get_their_private_booking_photo(
    rest_client: AsyncTestClient[Litestar],
    db_sessionmaker,
    create_user,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    customer = await create_user(email="customer-private-photo@example.com")
    cleaner = await create_user(
        email="cleaner-private-photo@example.com",
        user_type=UserType.CLEANER,
    )
    assert customer.customer_profile is not None
    assert cleaner.cleaner_profile is not None
    token = jwt_auth.create_token(identifier=str(customer.id))

    async with db_sessionmaker() as session:
        booking = BookingModel(
            customer_profile_id=customer.customer_profile.id,
            cleaner_profile_id=cleaner.cleaner_profile.id,
            service_date=datetime.date(2026, 3, 28),
            start_hour=9,
            end_hour=12,
            duration_hours=3,
            address_line1="900 Mission St",
            address_line2=None,
            city="San Francisco",
            state="CA",
            postal_code="94103",
            country_code="US",
            formatted=None,
            address_instructions=None,
            notes="Please focus on the kitchen.",
            status=BookingStatus.CONFIRMED,
            currency="USD",
            quoted_hourly_rate_cents=5000,
            gross_amount_cents=15000,
            platform_fee_cents=3000,
            cleaner_payout_cents=12000,
            cleaning_photo_storage_uris_json=["file:///tmp/private-booking-photo.png"],
        )
        session.add(booking)
        await session.commit()

    monkeypatch.setattr(
        BookingController,
        "_build_photo_storage",
        staticmethod(lambda: _FakeBookingPhotoStorage()),
    )

    response = await rest_client.get(
        f"/api/bookings/me/{booking.id}/photo",
        headers={"Authorization": f"Bearer {token}"},
    )

    assert response.status_code == HTTP_200_OK
    assert response.content == b"private-photo-bytes"
    assert response.headers["content-type"].startswith("image/png")
    assert response.headers["cache-control"] == "private, max-age=0, must-revalidate"


async def test_customer_private_booking_photo_returns_not_found_when_missing(
    rest_client: AsyncTestClient[Litestar],
    db_sessionmaker,
    create_user,
) -> None:
    customer = await create_user(email="customer-no-photo@example.com")
    cleaner = await create_user(
        email="cleaner-no-photo@example.com",
        user_type=UserType.CLEANER,
    )
    assert customer.customer_profile is not None
    assert cleaner.cleaner_profile is not None
    token = jwt_auth.create_token(identifier=str(customer.id))

    async with db_sessionmaker() as session:
        booking = BookingModel(
            customer_profile_id=customer.customer_profile.id,
            cleaner_profile_id=cleaner.cleaner_profile.id,
            service_date=datetime.date(2026, 3, 29),
            start_hour=10,
            end_hour=12,
            duration_hours=2,
            address_line1="901 Howard St",
            address_line2=None,
            city="San Francisco",
            state="CA",
            postal_code="94103",
            country_code="US",
            formatted=None,
            address_instructions=None,
            notes=None,
            status=BookingStatus.CONFIRMED,
            currency="USD",
            quoted_hourly_rate_cents=4800,
            gross_amount_cents=9600,
            platform_fee_cents=1920,
            cleaner_payout_cents=7680,
        )
        session.add(booking)
        await session.commit()

    response = await rest_client.get(
        f"/api/bookings/me/{booking.id}/photo",
        headers={"Authorization": f"Bearer {token}"},
    )

    assert response.status_code == HTTP_404_NOT_FOUND
    assert response.json() == {
        "status_code": HTTP_404_NOT_FOUND,
        "detail": f"Booking photo not found: {booking.id}.",
    }


async def test_cleaner_cannot_get_customer_private_booking_photo(
    rest_client: AsyncTestClient[Litestar],
    db_sessionmaker,
    create_user,
) -> None:
    customer = await create_user(email="customer-photo-protected@example.com")
    cleaner = await create_user(
        email="cleaner-photo-protected@example.com",
        user_type=UserType.CLEANER,
    )
    assert customer.customer_profile is not None
    assert cleaner.cleaner_profile is not None
    token = jwt_auth.create_token(identifier=str(cleaner.id))

    async with db_sessionmaker() as session:
        booking = BookingModel(
            customer_profile_id=customer.customer_profile.id,
            cleaner_profile_id=cleaner.cleaner_profile.id,
            service_date=datetime.date(2026, 3, 30),
            start_hour=13,
            end_hour=15,
            duration_hours=2,
            address_line1="902 Howard St",
            address_line2=None,
            city="San Francisco",
            state="CA",
            postal_code="94103",
            country_code="US",
            formatted=None,
            address_instructions=None,
            notes="Private booking photo should stay customer-only.",
            status=BookingStatus.CONFIRMED,
            currency="USD",
            quoted_hourly_rate_cents=5200,
            gross_amount_cents=10400,
            platform_fee_cents=2080,
            cleaner_payout_cents=8320,
            cleaning_photo_storage_uri="file:///tmp/private-booking-photo.png",
        )
        session.add(booking)
        await session.commit()

    response = await rest_client.get(
        f"/api/bookings/me/{booking.id}/photo",
        headers={"Authorization": f"Bearer {token}"},
    )

    assert response.status_code == HTTP_403_FORBIDDEN
    assert response.json() == {
        "status_code": HTTP_403_FORBIDDEN,
        "detail": "Booking is only available for customer accounts.",
    }
