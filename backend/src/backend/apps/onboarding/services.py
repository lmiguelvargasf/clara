import re
from collections.abc import Mapping
from dataclasses import dataclass
from typing import cast

from sqlalchemy.ext.asyncio import AsyncSession

from backend.apps.onboarding.schemas import OnboardingProfile, ServerUser
from backend.apps.users.auth import create_access_token
from backend.apps.users.services import UserAlreadyExistsError, UserService

_FIELD_ALIASES: dict[str, tuple[str, ...]] = {
    "first_name": ("first_name", "firstName", "firstname"),
    "last_name": ("last_name", "lastName", "lastname"),
    "email": ("email",),
    "phone": ("phone", "phone_number", "phoneNumber"),
    "address_line1": ("address_line1", "line1", "address_line", "address"),
    "city": ("city",),
    "state": ("state",),
    "postal_code": ("postal_code", "postalCode", "zip", "zip_code"),
    "country_code": ("country_code", "countryCode"),
    "formatted": ("formatted", "formatted_address", "formattedAddress"),
    "home_details": ("home_details", "homeDetails", "address_instructions"),
}

_REQUIRED_FIELDS: tuple[str, ...] = (
    "first_name",
    "last_name",
    "email",
    "phone",
)


class OnboardingSessionError(ValueError):
    pass


class OnboardingMissingRequiredFieldsError(OnboardingSessionError):
    def __init__(self, missing_fields: list[str]) -> None:
        self.missing_fields = missing_fields
        super().__init__(
            "Missing required onboarding fields: " + ", ".join(missing_fields)
        )


class OnboardingPasswordRequiredError(OnboardingSessionError):
    def __init__(self) -> None:
        super().__init__("Password is required before creating the account.")


class OnboardingPasswordConfirmationRequiredError(OnboardingSessionError):
    def __init__(self) -> None:
        super().__init__(
            "Password confirmation is required before creating the account."
        )


class OnboardingPasswordConfirmationMismatchError(OnboardingSessionError):
    def __init__(self) -> None:
        super().__init__("Password confirmation does not match.")


class OnboardingPasswordTooShortError(OnboardingSessionError):
    def __init__(self) -> None:
        super().__init__("Password must be at least 8 characters.")


class OnboardingPasswordMissingUppercaseError(OnboardingSessionError):
    def __init__(self) -> None:
        super().__init__("Password must contain at least one uppercase letter.")


class OnboardingPasswordMissingLowercaseError(OnboardingSessionError):
    def __init__(self) -> None:
        super().__init__("Password must contain at least one lowercase letter.")


class OnboardingPasswordMissingNumberError(OnboardingSessionError):
    def __init__(self) -> None:
        super().__init__("Password must contain at least one number.")


class OnboardingPasswordMissingSpecialCharError(OnboardingSessionError):
    def __init__(self) -> None:
        super().__init__("Password must contain at least one special character.")


class OnboardingDuplicateEmailError(OnboardingSessionError):
    def __init__(self) -> None:
        super().__init__("User already exists.")


@dataclass(slots=True, frozen=True)
class OnboardingAccountCreated:
    token: str
    user: ServerUser


def _normalize_text(value: object) -> str | None:
    if not isinstance(value, str):
        return None
    cleaned = value.strip()
    if not cleaned:
        return None
    return cleaned


class OnboardingSessionState:
    def __init__(self) -> None:
        self._profile: dict[str, str] = {}
        self._pending_password: str | None = None

    @property
    def profile(self) -> OnboardingProfile:
        return cast(OnboardingProfile, dict(self._profile))

    def set_pending_password(
        self,
        password: str,
        password_confirmation: str,
    ) -> None:
        cleaned_password = password.strip()
        if not cleaned_password:
            raise OnboardingPasswordRequiredError
        if len(cleaned_password) < 8:
            raise OnboardingPasswordTooShortError
        if not re.search(r"[A-Z]", cleaned_password):
            raise OnboardingPasswordMissingUppercaseError
        if not re.search(r"[a-z]", cleaned_password):
            raise OnboardingPasswordMissingLowercaseError
        if not re.search(r"[0-9]", cleaned_password):
            raise OnboardingPasswordMissingNumberError
        if not re.search(r"[^A-Za-z0-9]", cleaned_password):
            raise OnboardingPasswordMissingSpecialCharError
        cleaned_confirmation = password_confirmation.strip()
        if not cleaned_confirmation:
            raise OnboardingPasswordConfirmationRequiredError
        if cleaned_confirmation != cleaned_password:
            raise OnboardingPasswordConfirmationMismatchError
        self._pending_password = cleaned_password

    def merge_profile_patch(self, patch: Mapping[str, object]) -> OnboardingProfile:
        changes: dict[str, str] = {}
        for canonical_field, aliases in _FIELD_ALIASES.items():
            raw_value: object | None = None
            for alias in aliases:
                if alias in patch:
                    raw_value = patch[alias]
                    break
            if raw_value is None:
                continue
            cleaned = _normalize_text(raw_value)
            if cleaned is None:
                continue
            if canonical_field == "country_code":
                cleaned = cleaned.upper()
                if len(cleaned) != 2:
                    continue
            current_value = self._profile.get(canonical_field)
            if current_value == cleaned:
                continue
            self._profile[canonical_field] = cleaned
            changes[canonical_field] = cleaned

        full_name = _normalize_text(patch.get("name")) or _normalize_text(
            patch.get("full_name")
        )
        if full_name and "first_name" not in changes and "last_name" not in changes:
            parts = full_name.split()
            if parts:
                first_name = parts[0]
                last_name = " ".join(parts[1:]).strip()
                if first_name and self._profile.get("first_name") != first_name:
                    self._profile["first_name"] = first_name
                    changes["first_name"] = first_name
                if last_name and self._profile.get("last_name") != last_name:
                    self._profile["last_name"] = last_name
                    changes["last_name"] = last_name

        return cast(OnboardingProfile, changes)

    def _missing_required_fields(self) -> list[str]:
        missing_fields = [
            field_name
            for field_name in _REQUIRED_FIELDS
            if field_name not in self._profile
        ]
        if self._pending_password is None:
            missing_fields.append("password")
        return missing_fields

    async def create_customer_account(
        self,
        *,
        db_session: AsyncSession,
        users_service: UserService,
    ) -> OnboardingAccountCreated:
        missing_fields = self._missing_required_fields()
        if missing_fields:
            raise OnboardingMissingRequiredFieldsError(missing_fields)
        if self._pending_password is None:
            raise OnboardingPasswordRequiredError

        try:
            # Onboarding intentionally creates a minimal customer account.
            # Address collection is deferred to booking setup.
            user = await users_service.create_customer_account(
                db_session=db_session,
                email=self._profile["email"],
                password=self._pending_password,
                first_name=self._profile["first_name"],
                last_name=self._profile["last_name"],
                phone_number=self._profile["phone"],
                is_active=True,
            )
        except UserAlreadyExistsError as exc:
            raise OnboardingDuplicateEmailError from exc

        self._pending_password = None
        return OnboardingAccountCreated(
            token=create_access_token(user),
            user={
                "id": user.id,
                "email": user.email,
                "first_name": user.first_name,
                "last_name": user.last_name,
            },
        )
