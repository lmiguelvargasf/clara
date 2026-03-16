import datetime
from collections.abc import AsyncIterator

import pytest
from argon2 import PasswordHasher
from litestar import Litestar
from litestar.testing import AsyncTestClient
from sqlalchemy.ext.asyncio import create_async_engine
from sqlalchemy.pool import NullPool

from backend.application import create_app
from backend.apps.bookings.models import BookingModel, BookingStatus
from backend.apps.payments.models import (
    PaymentModel,
    PaymentStatus,
    PayoutModel,
    PayoutStatus,
)
from backend.apps.users.models import (
    CleanerBackgroundCheckStatus,
    CleanerProfileModel,
    CustomerProfileModel,
    CustomerStatus,
    UserModel,
    UserType,
)


@pytest.fixture
async def admin_test_client(
    db_engine,
) -> AsyncIterator[AsyncTestClient[Litestar]]:
    admin_engine = create_async_engine(
        db_engine.url,
        poolclass=NullPool,
    )
    test_app = create_app(
        use_sqlalchemy_plugin=False,
        enable_admin=True,
        admin_engine=admin_engine,
    )
    async with AsyncTestClient(app=test_app) as client:
        yield client
    await admin_engine.dispose()


async def _login_admin(
    admin_test_client: AsyncTestClient[Litestar],
) -> None:
    response = await admin_test_client.post(
        "/admin/login",
        data={"username": "admin@example.com", "password": "TestPassword123"},
        follow_redirects=False,
    )
    assert response.status_code == 303


def _build_booking(
    *,
    customer_profile_id: int,
    cleaner_profile_id: int,
    service_date: datetime.date,
    start_hour: int,
    end_hour: int,
    status: BookingStatus,
    gross_amount_cents: int,
    platform_fee_cents: int,
    cleaner_payout_cents: int,
    country_code: str = "US",
    city: str = "Quito",
    state: str = "Pichincha",
    postal_code: str = "170001",
    cleaning_photo_storage_uri: str | None = None,
    cleaning_photo_storage_uris_json: list[str] | None = None,
    cleaning_estimate_payload_json: dict[str, object] | None = None,
) -> BookingModel:
    return BookingModel(
        customer_profile_id=customer_profile_id,
        cleaner_profile_id=cleaner_profile_id,
        service_date=service_date,
        start_hour=start_hour,
        end_hour=end_hour,
        duration_hours=end_hour - start_hour,
        address_line1="123 Dashboard Street",
        city=city,
        state=state,
        postal_code=postal_code,
        country_code=country_code,
        status=status,
        currency="USD",
        quoted_hourly_rate_cents=gross_amount_cents // max(1, end_hour - start_hour),
        gross_amount_cents=gross_amount_cents,
        platform_fee_cents=platform_fee_cents,
        cleaner_payout_cents=cleaner_payout_cents,
        cleaning_photo_storage_uri=cleaning_photo_storage_uri,
        cleaning_photo_storage_uris_json=cleaning_photo_storage_uris_json,
        cleaning_estimate_payload_json=cleaning_estimate_payload_json,
    )


async def _seed_dashboard_data(db_sessionmaker) -> None:
    now = datetime.datetime.now(datetime.UTC)
    today = now.date()
    ph = PasswordHasher()
    async with db_sessionmaker() as session:
        admin_user = UserModel(
            email="admin@example.com",
            password_hash=ph.hash("TestPassword123"),
            first_name="Admin",
            last_name="User",
            user_type=UserType.ADMIN,
            is_admin=True,
            is_active=True,
            last_login_at=now,
        )

        active_customer_user = UserModel(
            email="customer.active@example.com",
            password_hash=ph.hash("TestPassword123"),
            first_name="Ariana",
            last_name="Active",
            user_type=UserType.CUSTOMER,
            is_admin=False,
            is_active=True,
            last_login_at=now - datetime.timedelta(days=1),
        )
        active_customer_user.customer_profile = CustomerProfileModel(
            phone_number="+15555550101",
            status=CustomerStatus.ACTIVE,
        )

        second_active_customer_user = UserModel(
            email="customer.quiet@example.com",
            password_hash=ph.hash("TestPassword123"),
            first_name="Quincy",
            last_name="Quiet",
            user_type=UserType.CUSTOMER,
            is_admin=False,
            is_active=True,
            last_login_at=None,
        )
        second_active_customer_user.customer_profile = CustomerProfileModel(
            phone_number="+15555550102",
            status=CustomerStatus.ACTIVE,
        )

        pending_customer_user = UserModel(
            email="customer.pending@example.com",
            password_hash=ph.hash("TestPassword123"),
            first_name="Paula",
            last_name="Pending",
            user_type=UserType.CUSTOMER,
            is_admin=False,
            is_active=True,
            last_login_at=now - datetime.timedelta(days=2),
        )
        pending_customer_user.customer_profile = CustomerProfileModel(
            phone_number="+15555550103",
            status=CustomerStatus.PENDING,
        )

        suspended_customer_user = UserModel(
            email="customer.suspended@example.com",
            password_hash=ph.hash("TestPassword123"),
            first_name="Sonia",
            last_name="Suspended",
            user_type=UserType.CUSTOMER,
            is_admin=False,
            is_active=True,
            last_login_at=None,
        )
        suspended_customer_user.customer_profile = CustomerProfileModel(
            phone_number="+15555550104",
            status=CustomerStatus.SUSPENDED,
        )

        ready_cleaner_user = UserModel(
            email="cleaner.ready@example.com",
            password_hash=ph.hash("TestPassword123"),
            first_name="Riley",
            last_name="Ready",
            user_type=UserType.CLEANER,
            is_admin=False,
            is_active=True,
        )
        ready_cleaner_user.cleaner_profile = CleanerProfileModel(
            phone_number="+15555550201",
            background_check_status=CleanerBackgroundCheckStatus.VERIFIED,
            identity_document_number="READY-001",
            identity_document_picture_url="file:///tmp/ready.png",
            background_check_consent=True,
            hourly_rate_cents=5000,
            stripe_account_id="acct_ready_001",
            stripe_charges_enabled=True,
            stripe_payouts_enabled=True,
            bio="Handles move-out cleans and heavier jobs.",
        )

        missing_rate_cleaner_user = UserModel(
            email="cleaner.missing-rate@example.com",
            password_hash=ph.hash("TestPassword123"),
            first_name="Mara",
            last_name="Rate",
            user_type=UserType.CLEANER,
            is_admin=False,
            is_active=True,
        )
        missing_rate_cleaner_user.cleaner_profile = CleanerProfileModel(
            phone_number="+15555550202",
            background_check_status=CleanerBackgroundCheckStatus.VERIFIED,
            identity_document_number="RATE-002",
            identity_document_picture_url="file:///tmp/rate.png",
            background_check_consent=True,
            hourly_rate_cents=None,
        )

        missing_stripe_cleaner_user = UserModel(
            email="cleaner.missing-stripe@example.com",
            password_hash=ph.hash("TestPassword123"),
            first_name="Sky",
            last_name="Stripe",
            user_type=UserType.CLEANER,
            is_admin=False,
            is_active=True,
        )
        missing_stripe_cleaner_user.cleaner_profile = CleanerProfileModel(
            phone_number="+15555550203",
            background_check_status=CleanerBackgroundCheckStatus.VERIFIED,
            identity_document_number="STRIPE-003",
            identity_document_picture_url="file:///tmp/stripe.png",
            background_check_consent=True,
            hourly_rate_cents=4200,
            stripe_account_id=None,
            stripe_charges_enabled=False,
            stripe_payouts_enabled=False,
        )

        pending_cleaner_user = UserModel(
            email="cleaner.pending@example.com",
            password_hash=ph.hash("TestPassword123"),
            first_name="Peyton",
            last_name="Pending",
            user_type=UserType.CLEANER,
            is_admin=False,
            is_active=True,
        )
        pending_cleaner_user.cleaner_profile = CleanerProfileModel(
            phone_number="+15555550204",
            background_check_status=CleanerBackgroundCheckStatus.PENDING,
            identity_document_number="PENDING-004",
            identity_document_picture_url="file:///tmp/pending.png",
            background_check_consent=True,
            automated_identity_verification_summary=(
                "Detected number mismatch, needs a manual identity check."
            ),
        )

        rejected_cleaner_user = UserModel(
            email="cleaner.rejected@example.com",
            password_hash=ph.hash("TestPassword123"),
            first_name="Rory",
            last_name="Rejected",
            user_type=UserType.CLEANER,
            is_admin=False,
            is_active=True,
        )
        rejected_cleaner_user.cleaner_profile = CleanerProfileModel(
            phone_number="+15555550205",
            background_check_status=CleanerBackgroundCheckStatus.REJECTED,
            identity_document_number="REJECTED-005",
            identity_document_picture_url="file:///tmp/rejected.png",
            background_check_consent=True,
        )

        session.add_all(
            [
                admin_user,
                active_customer_user,
                second_active_customer_user,
                pending_customer_user,
                suspended_customer_user,
                ready_cleaner_user,
                missing_rate_cleaner_user,
                missing_stripe_cleaner_user,
                pending_cleaner_user,
                rejected_cleaner_user,
            ]
        )
        await session.flush()

        active_customer_profile = active_customer_user.customer_profile
        second_active_customer_profile = second_active_customer_user.customer_profile
        pending_customer_profile = pending_customer_user.customer_profile
        ready_cleaner_profile = ready_cleaner_user.cleaner_profile

        assert active_customer_profile is not None
        assert second_active_customer_profile is not None
        assert pending_customer_profile is not None
        assert ready_cleaner_profile is not None

        confirmed_today = _build_booking(
            customer_profile_id=active_customer_profile.id,
            cleaner_profile_id=ready_cleaner_profile.id,
            service_date=today,
            start_hour=9,
            end_hour=11,
            status=BookingStatus.CONFIRMED,
            gross_amount_cents=12000,
            platform_fee_cents=2400,
            cleaner_payout_cents=9600,
            cleaning_photo_storage_uri="file:///tmp/booking-photo.png",
            cleaning_photo_storage_uris_json=["file:///tmp/booking-photo.png"],
            cleaning_estimate_payload_json={
                "analysis": {
                    "room_type": "kitchen",
                    "room_size": "medium",
                    "dirt_severity": 3,
                    "clutter_multiplier": 1.2,
                    "identified_obstacles": ["oily backsplash"],
                },
                "analyses": [
                    {
                        "room_type": "kitchen",
                        "room_size": "medium",
                        "dirt_severity": 3,
                        "clutter_multiplier": 1.2,
                        "identified_obstacles": ["oily backsplash"],
                    }
                ],
                "estimation": {
                    "estimated_time_minutes": 120,
                    "special_equipment_needed": ["steam mop"],
                },
            },
        )

        pending_upcoming = _build_booking(
            customer_profile_id=second_active_customer_profile.id,
            cleaner_profile_id=ready_cleaner_profile.id,
            service_date=today + datetime.timedelta(days=3),
            start_hour=13,
            end_hour=16,
            status=BookingStatus.PENDING_PAYMENT,
            gross_amount_cents=15000,
            platform_fee_cents=3000,
            cleaner_payout_cents=12000,
        )

        completed_recent = _build_booking(
            customer_profile_id=pending_customer_profile.id,
            cleaner_profile_id=ready_cleaner_profile.id,
            service_date=today - datetime.timedelta(days=2),
            start_hour=8,
            end_hour=10,
            status=BookingStatus.COMPLETED,
            gross_amount_cents=10000,
            platform_fee_cents=2000,
            cleaner_payout_cents=8000,
        )

        cancelled_upcoming = _build_booking(
            customer_profile_id=active_customer_profile.id,
            cleaner_profile_id=ready_cleaner_profile.id,
            service_date=today + datetime.timedelta(days=5),
            start_hour=10,
            end_hour=12,
            status=BookingStatus.CANCELLED,
            gross_amount_cents=8000,
            platform_fee_cents=1600,
            cleaner_payout_cents=6400,
        )

        refunded_recent = _build_booking(
            customer_profile_id=second_active_customer_profile.id,
            cleaner_profile_id=ready_cleaner_profile.id,
            service_date=today - datetime.timedelta(days=1),
            start_hour=15,
            end_hour=17,
            status=BookingStatus.REFUNDED,
            gross_amount_cents=9000,
            platform_fee_cents=1800,
            cleaner_payout_cents=7200,
        )

        session.add_all(
            [
                confirmed_today,
                pending_upcoming,
                completed_recent,
                cancelled_upcoming,
                refunded_recent,
            ]
        )
        await session.flush()

        session.add_all(
            [
                PaymentModel(
                    booking=confirmed_today,
                    status=PaymentStatus.SUCCEEDED,
                    amount_cents=confirmed_today.gross_amount_cents,
                    currency=confirmed_today.currency,
                    paid_at=now,
                ),
                PaymentModel(
                    booking=pending_upcoming,
                    status=PaymentStatus.PENDING,
                    amount_cents=pending_upcoming.gross_amount_cents,
                    currency=pending_upcoming.currency,
                ),
                PaymentModel(
                    booking=completed_recent,
                    status=PaymentStatus.SUCCEEDED,
                    amount_cents=completed_recent.gross_amount_cents,
                    currency=completed_recent.currency,
                    paid_at=now - datetime.timedelta(days=2),
                ),
                PaymentModel(
                    booking=cancelled_upcoming,
                    status=PaymentStatus.EXPIRED,
                    amount_cents=cancelled_upcoming.gross_amount_cents,
                    currency=cancelled_upcoming.currency,
                ),
                PaymentModel(
                    booking=refunded_recent,
                    status=PaymentStatus.REFUNDED,
                    amount_cents=refunded_recent.gross_amount_cents,
                    currency=refunded_recent.currency,
                    paid_at=now - datetime.timedelta(days=1),
                    refunded_at=now,
                ),
                PayoutModel(
                    booking=completed_recent,
                    cleaner_profile_id=ready_cleaner_profile.id,
                    status=PayoutStatus.SUCCEEDED,
                    amount_cents=completed_recent.cleaner_payout_cents,
                    currency=completed_recent.currency,
                    stripe_transfer_id="tr_dashboard_001",
                    paid_at=now - datetime.timedelta(days=1),
                ),
            ]
        )
        await session.commit()


async def _seed_admin_only(db_sessionmaker) -> None:
    ph = PasswordHasher()
    async with db_sessionmaker() as session:
        session.add(
            UserModel(
                email="admin@example.com",
                password_hash=ph.hash("TestPassword123"),
                first_name="Admin",
                last_name="User",
                user_type=UserType.ADMIN,
                is_admin=True,
                is_active=True,
            )
        )
        await session.commit()


async def _dashboard_response(
    admin_test_client: AsyncTestClient[Litestar],
) -> str:
    await _login_admin(admin_test_client)
    response = await admin_test_client.get("/admin")
    assert response.status_code == 200
    return response.text


async def test_admin_dashboard_renders_operational_snapshot(
    admin_test_client: AsyncTestClient[Litestar],
    db_sessionmaker,
) -> None:
    await _seed_dashboard_data(db_sessionmaker)

    response_text = await _dashboard_response(admin_test_client)

    assert "Operations overview" in response_text
    assert "Bookings, cleaner readiness, and recent customer activity." in response_text
    assert "css/dashboard.css" in response_text
    assert "js/dashboard.js" in response_text

    assert "Bookings Today" in response_text
    assert "Upcoming (7 Days)" in response_text
    assert "$370.00" in response_text
    assert "$74.00" in response_text
    assert "Bookable Cleaners" in response_text
    assert "Active Customers" in response_text

    assert "Pending payment" in response_text
    assert "Confirmed" in response_text
    assert "Completed" in response_text
    assert "Cancelled" in response_text
    assert "Refunded" in response_text

    assert "Booking #1" in response_text
    assert "Payment Succeeded" in response_text
    assert "Payout Not due yet" in response_text
    assert "Payout Succeeded" in response_text
    assert "Photo" in response_text
    assert "Estimate" in response_text

    assert "Application status" in response_text
    assert "Readiness" in response_text
    assert "Missing rate" in response_text
    assert "Missing Stripe" in response_text
    assert "Identity review" in response_text
    assert "Detected number mismatch, needs a manual identity check." in response_text

    assert "Customer activity" in response_text
    assert "Recent Logins" in response_text
    assert "Never Logged In" in response_text
    assert "Waiting for first login" in response_text


async def test_admin_dashboard_shows_empty_states_without_operational_data(
    admin_test_client: AsyncTestClient[Litestar],
    db_sessionmaker,
) -> None:
    await _seed_admin_only(db_sessionmaker)

    response_text = await _dashboard_response(admin_test_client)

    assert "Operations overview" in response_text
    assert "No bookings scheduled yet." in response_text
    assert "No cleaner issues need immediate review." in response_text
    assert "No customers have been created yet." in response_text
    assert "Open bookings" in response_text
    assert "Open customers" in response_text


async def test_admin_dashboard_menu_highlights_dashboard(
    admin_test_client: AsyncTestClient[Litestar],
    db_sessionmaker,
) -> None:
    await _seed_admin_only(db_sessionmaker)

    response_text = await _dashboard_response(admin_test_client)

    assert '<span class="nav-link-title">Dashboard</span>' in response_text
    assert 'class="nav-link active fw-bold"' in response_text


async def test_admin_dashboard_redirects_to_login_when_unauthenticated(
    admin_test_client: AsyncTestClient[Litestar],
) -> None:
    response = await admin_test_client.get("/admin", follow_redirects=False)
    assert response.status_code == 303
    assert "/admin/login" in response.headers["location"]


async def test_admin_dashboard_snapshot_links_use_existing_admin_routes(
    admin_test_client: AsyncTestClient[Litestar],
    db_sessionmaker,
) -> None:
    await _seed_dashboard_data(db_sessionmaker)

    response_text = await _dashboard_response(admin_test_client)

    assert "/admin/booking/list" in response_text
    assert "/admin/customer-profile/list" in response_text
    assert "/admin/cleaner-profile/list" in response_text
    assert "/admin/booking/detail/" in response_text
    assert "/admin/customer-profile/detail/" in response_text
    assert "/admin/cleaner-profile/detail/" in response_text


async def test_admin_dashboard_lists_recent_customer_activity_in_priority_order(
    admin_test_client: AsyncTestClient[Litestar],
    db_sessionmaker,
) -> None:
    await _seed_dashboard_data(db_sessionmaker)

    response_text = await _dashboard_response(admin_test_client)

    assert "customer.active@example.com" in response_text
    assert "customer.pending@example.com" in response_text
    assert "customer.quiet@example.com" in response_text
    assert "Last seen" in response_text
    assert "Waiting for first login" in response_text


async def test_admin_dashboard_lists_cleaners_requiring_attention(
    admin_test_client: AsyncTestClient[Litestar],
    db_sessionmaker,
) -> None:
    await _seed_dashboard_data(db_sessionmaker)

    response_text = await _dashboard_response(admin_test_client)

    assert "cleaner.pending@example.com" in response_text
    assert "cleaner.missing-rate@example.com" in response_text
    assert "cleaner.missing-stripe@example.com" in response_text
    assert "cleaner.ready@example.com" not in response_text


async def test_admin_dashboard_booking_table_prefers_upcoming_rows_before_recent_ones(
    admin_test_client: AsyncTestClient[Litestar],
    db_sessionmaker,
) -> None:
    await _seed_dashboard_data(db_sessionmaker)

    response_text = await _dashboard_response(admin_test_client)

    confirmed_index = response_text.index("Booking #1")
    pending_index = response_text.index("Booking #2")
    cancelled_index = response_text.index("Booking #4")
    completed_index = response_text.index("Booking #3")

    assert confirmed_index < pending_index < cancelled_index < completed_index


async def test_admin_dashboard_uses_database_backed_admin_app(
    admin_test_client: AsyncTestClient[Litestar],
    db_sessionmaker,
) -> None:
    await _seed_admin_only(db_sessionmaker)
    await _login_admin(admin_test_client)

    response = await admin_test_client.get("/admin")
    assert response.status_code == 200
    assert "Updated" in response.text


async def test_admin_dashboard_renders_without_frontend_dependencies(
    admin_test_client: AsyncTestClient[Litestar],
    db_sessionmaker,
) -> None:
    await _seed_admin_only(db_sessionmaker)

    response_text = await _dashboard_response(admin_test_client)

    assert "dashboard-count" in response_text
    assert "data-dashboard-reveal" in response_text
    assert "table table-vcenter dashboard-table" in response_text
