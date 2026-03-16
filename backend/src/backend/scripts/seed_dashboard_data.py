"""Seed realistic 30-day booking history for the admin dashboard revenue chart.

Run via the root Taskfile:
    task backend:seed-dashboard

Idempotent — skips rows that already exist by checking for the sentinel tag
in address_instructions. Safe to run multiple times.
"""

import asyncio
import datetime

from argon2 import PasswordHasher
from rich.console import Console
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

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
from backend.config.alchemy import alchemy_config

console = Console()

_SEED_TAG = "seed:dashboard-v1"
_PH = PasswordHasher()

# Booking configs spread over 30 days: (days_ago, status, gross_cents, fee_pct)
_BOOKING_TEMPLATES: list[tuple[int, BookingStatus, int, float]] = [
    (1, BookingStatus.CONFIRMED, 24600, 0.20),
    (1, BookingStatus.CONFIRMED, 18000, 0.20),
    (2, BookingStatus.COMPLETED, 32000, 0.20),
    (3, BookingStatus.COMPLETED, 15000, 0.20),
    (4, BookingStatus.CONFIRMED, 21600, 0.20),
    (5, BookingStatus.COMPLETED, 28000, 0.20),
    (6, BookingStatus.COMPLETED, 12500, 0.20),
    (7, BookingStatus.PENDING_PAYMENT, 19000, 0.20),
    (8, BookingStatus.COMPLETED, 34000, 0.20),
    (9, BookingStatus.CONFIRMED, 22000, 0.20),
    (10, BookingStatus.COMPLETED, 16000, 0.20),
    (11, BookingStatus.COMPLETED, 29000, 0.20),
    (12, BookingStatus.CANCELLED, 18000, 0.20),
    (13, BookingStatus.COMPLETED, 24000, 0.20),
    (14, BookingStatus.COMPLETED, 31000, 0.20),
    (15, BookingStatus.CONFIRMED, 17500, 0.20),
    (16, BookingStatus.COMPLETED, 26000, 0.20),
    (17, BookingStatus.COMPLETED, 14000, 0.20),
    (18, BookingStatus.REFUNDED, 22000, 0.20),
    (19, BookingStatus.COMPLETED, 38000, 0.20),
    (20, BookingStatus.COMPLETED, 20000, 0.20),
    (21, BookingStatus.CONFIRMED, 15500, 0.20),
    (22, BookingStatus.COMPLETED, 27000, 0.20),
    (23, BookingStatus.COMPLETED, 33000, 0.20),
    (24, BookingStatus.COMPLETED, 19000, 0.20),
    (25, BookingStatus.COMPLETED, 41000, 0.20),
    (26, BookingStatus.COMPLETED, 12000, 0.20),
    (27, BookingStatus.CONFIRMED, 23000, 0.20),
    (28, BookingStatus.COMPLETED, 35000, 0.20),
    (29, BookingStatus.COMPLETED, 28500, 0.20),
]


async def _get_or_create_seed_cleaner(session: AsyncSession) -> CleanerProfileModel:
    existing = await session.scalar(
        select(CleanerProfileModel)
        .join(UserModel, CleanerProfileModel.user_id == UserModel.id)
        .where(UserModel.email == "seed.cleaner@dashboard.local")
    )
    if existing:
        return existing

    user = UserModel(
        email="seed.cleaner@dashboard.local",
        password_hash=_PH.hash("SeedPassword1!"),
        first_name="Demo",
        last_name="Cleaner",
        user_type=UserType.CLEANER,
        is_admin=False,
        is_active=True,
    )
    session.add(user)
    await session.flush()

    profile = CleanerProfileModel(
        user_id=user.id,
        phone_number="+15550001234",
        background_check_status=CleanerBackgroundCheckStatus.VERIFIED,
        identity_document_number="SEED-ID-000001",
        identity_document_picture_url="https://example.com/seed-id.jpg",
        hourly_rate_cents=8000,
        currency="USD",
        stripe_account_id="acct_seed_demo",
        stripe_charges_enabled=True,
        stripe_payouts_enabled=True,
        background_check_consent=True,
        bio="Seed cleaner for dashboard demo data.",
    )
    session.add(profile)
    await session.flush()
    console.print("[cyan]Created seed cleaner[/cyan]")
    return profile


async def _get_or_create_seed_customer(session: AsyncSession) -> CustomerProfileModel:
    existing = await session.scalar(
        select(CustomerProfileModel)
        .join(UserModel, CustomerProfileModel.user_id == UserModel.id)
        .where(UserModel.email == "seed.customer@dashboard.local")
    )
    if existing:
        return existing

    user = UserModel(
        email="seed.customer@dashboard.local",
        password_hash=_PH.hash("SeedPassword1!"),
        first_name="Demo",
        last_name="Customer",
        user_type=UserType.CUSTOMER,
        is_admin=False,
        is_active=True,
        last_login_at=datetime.datetime.now(datetime.UTC),
    )
    session.add(user)
    await session.flush()

    profile = CustomerProfileModel(
        user_id=user.id,
        phone_number="+15550005678",
        status=CustomerStatus.ACTIVE,
        stripe_customer_id="cus_seed_demo",
    )
    session.add(profile)
    await session.flush()
    console.print("[cyan]Created seed customer[/cyan]")
    return profile


async def _seed_bookings(
    session: AsyncSession,
    cleaner: CleanerProfileModel,
    customer: CustomerProfileModel,
) -> int:
    now = datetime.datetime.now(datetime.UTC)
    today = now.date()

    # Check how many seed bookings already exist
    existing_count = await session.scalar(
        select(BookingModel.id)
        .where(BookingModel.address_instructions == _SEED_TAG)
        .limit(1)
    )
    if existing_count is not None:
        console.print("[yellow]Seed bookings already exist — skipping.[/yellow]")
        return 0

    created = 0
    for days_ago, status, gross_cents, fee_pct in _BOOKING_TEMPLATES:
        created_at = now - datetime.timedelta(days=days_ago)
        # Deterministic hour spread so each booking looks natural
        created_at += datetime.timedelta(hours=(days_ago * 7 + 8) % 13 + 7)
        service_date = today - datetime.timedelta(days=days_ago - 1)
        start_hour = [8, 9, 10, 11, 13, 14, 15][days_ago % 7]
        duration = [2, 3, 4][days_ago % 3]
        end_hour = start_hour + duration

        fee_cents = int(gross_cents * fee_pct)
        payout_cents = gross_cents - fee_cents

        booking = BookingModel(
            customer_profile_id=customer.id,
            cleaner_profile_id=cleaner.id,
            service_date=service_date,
            start_hour=start_hour,
            end_hour=end_hour,
            duration_hours=duration,
            address_line1="123 Demo Street",
            city="San Francisco",
            state="CA",
            postal_code="94102",
            country_code="US",
            formatted="123 Demo Street, San Francisco CA 94102",
            address_instructions=_SEED_TAG,
            status=status,
            currency="USD",
            quoted_hourly_rate_cents=cleaner.hourly_rate_cents,
            gross_amount_cents=gross_cents,
            platform_fee_cents=fee_cents,
            cleaner_payout_cents=payout_cents,
        )
        # Manually set created_at to backdate it
        session.add(booking)
        await session.flush()

        # Fix created_at via direct update after flush
        booking.created_at = created_at
        booking.updated_at = created_at

        # Add payment
        if status in (
            BookingStatus.CONFIRMED,
            BookingStatus.COMPLETED,
            BookingStatus.REFUNDED,
        ):
            payment = PaymentModel(
                booking_id=booking.id,
                status=PaymentStatus.SUCCEEDED
                if status != BookingStatus.REFUNDED
                else PaymentStatus.REFUNDED,
                amount_cents=gross_cents,
                currency="USD",
                stripe_payment_intent_id=f"pi_seed_{booking.id:04d}",
                stripe_charge_id=f"ch_seed_{booking.id:04d}",
                paid_at=created_at + datetime.timedelta(hours=1),
                refunded_at=created_at + datetime.timedelta(hours=2)
                if status == BookingStatus.REFUNDED
                else None,
            )
            session.add(payment)
        elif status == BookingStatus.PENDING_PAYMENT:
            payment = PaymentModel(
                booking_id=booking.id,
                status=PaymentStatus.PENDING,
                amount_cents=gross_cents,
                currency="USD",
                checkout_url="https://checkout.stripe.com/seed",
            )
            session.add(payment)

        # Add payout for completed bookings
        if status == BookingStatus.COMPLETED:
            payout = PayoutModel(
                booking_id=booking.id,
                cleaner_profile_id=cleaner.id,
                status=PayoutStatus.SUCCEEDED,
                amount_cents=payout_cents,
                currency="USD",
                stripe_transfer_id=f"tr_seed_{booking.id:04d}",
                paid_at=created_at + datetime.timedelta(hours=24),
            )
            session.add(payout)

        created += 1

    await session.commit()
    return created


async def main() -> None:
    console.print("[bold]Seeding dashboard data...[/bold]")
    async with alchemy_config.get_session() as session:
        cleaner = await _get_or_create_seed_cleaner(session)
        customer = await _get_or_create_seed_customer(session)
        await session.commit()

        n = await _seed_bookings(session, cleaner, customer)

    if n > 0:
        console.print(f"[green]✓ Created {n} seed bookings across 30 days.[/green]")
    console.print("[green]Done.[/green]")


if __name__ == "__main__":
    asyncio.run(main())
