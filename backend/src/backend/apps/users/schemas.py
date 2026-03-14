from msgspec import Struct

from .models import CleanerBackgroundCheckStatus, UserType


class CleanerProfileSummary(Struct):
    id: int
    background_check_status: CleanerBackgroundCheckStatus
    hourly_rate_cents: int | None = None
    currency: str = "USD"
    stripe_account_id: str | None = None
    stripe_charges_enabled: bool = False
    stripe_payouts_enabled: bool = False


class UserResponse(Struct):
    id: int
    email: str
    first_name: str
    last_name: str
    user_type: UserType
    phone_number: str | None = None
    profile_picture_url: str | None = None
    bio: str | None = None
    cleaner_profile: CleanerProfileSummary | None = None


class UserCreate(Struct):
    email: str
    password: str
    first_name: str
    last_name: str


class UserUpdate(Struct):
    email: str | None = None
    password: str | None = None
    first_name: str | None = None
    last_name: str | None = None
    phone_number: str | None = None
    bio: str | None = None
    hourly_rate_cents: int | None = None


class LoginRequest(Struct):
    email: str
    password: str


class LoginResponse(Struct):
    token: str
    user: UserResponse
    reactivated: bool


class DeleteResponse(Struct):
    deleted: bool
