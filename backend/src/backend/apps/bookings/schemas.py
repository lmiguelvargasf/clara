import datetime

from msgspec import Struct

from backend.apps.bookings.models import BookingStatus
from backend.apps.cleaning_estimator.schemas import CleaningEstimateResponse
from backend.apps.payments.models import PaymentStatus, PayoutStatus


class BookableCleanerResponse(Struct, kw_only=True):
    cleaner_id: int
    first_name: str
    last_name: str
    bio: str | None
    profile_picture_url: str | None
    hourly_rate_cents: int
    currency: str
    average_rating: float | None = None


class BookingCheckoutSessionRequest(Struct, kw_only=True):
    cleaner_id: int
    service_date: str
    start_hour: int
    end_hour: int
    address_line1: str
    city: str
    state: str
    postal_code: str
    address_line2: str | None = None
    country_code: str = "US"
    formatted: str | None = None
    address_instructions: str | None = None
    notes: str | None = None
    cleaning_estimate_receipt: str | None = None


class BookingCheckoutSessionResponse(Struct, kw_only=True):
    booking_id: int
    checkout_url: str


class BookingCleanerSummary(Struct, kw_only=True):
    cleaner_id: int
    first_name: str
    last_name: str
    profile_picture_url: str | None


class BookingCustomerSummary(Struct, kw_only=True):
    customer_id: int
    first_name: str
    last_name: str
    email: str
    profile_picture_url: str | None


class BookingAddressSummary(Struct, kw_only=True):
    address_line1: str
    address_line2: str | None
    city: str
    state: str
    postal_code: str
    country_code: str
    formatted: str | None
    address_instructions: str | None


class BookingSummaryResponse(Struct, kw_only=True):
    id: int
    status: BookingStatus
    service_date: datetime.date
    start_hour: int
    end_hour: int
    duration_hours: int
    currency: str
    quoted_hourly_rate_cents: int
    gross_amount_cents: int
    platform_fee_cents: int
    cleaner_payout_cents: int
    notes: str | None
    address: BookingAddressSummary
    cleaner: BookingCleanerSummary
    mission_brief: str | None = None
    cleaning_estimate: CleaningEstimateResponse | None = None
    has_private_photo: bool = False
    payment_status: PaymentStatus | None = None
    payout_status: PayoutStatus | None = None


class AssignedBookingResponse(Struct, kw_only=True):
    id: int
    status: BookingStatus
    service_date: datetime.date
    start_hour: int
    end_hour: int
    duration_hours: int
    currency: str
    quoted_hourly_rate_cents: int
    gross_amount_cents: int
    platform_fee_cents: int
    cleaner_payout_cents: int
    notes: str | None
    address: BookingAddressSummary
    customer: BookingCustomerSummary
    mission_brief: str | None = None
    payment_status: PaymentStatus | None = None
    payout_status: PayoutStatus | None = None
