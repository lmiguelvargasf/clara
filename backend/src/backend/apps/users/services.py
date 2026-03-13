import datetime
from decimal import Decimal

from advanced_alchemy.extensions.litestar import repository, service
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHash, VerificationError, VerifyMismatchError
from asyncpg.exceptions import UniqueViolationError
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from backend.apps.addresses.models import AddressLabel, AddressModel
from backend.apps.addresses.services import AddressService

from .models import (
    CleanerBackgroundCheckStatus,
    CleanerProfileModel,
    CustomerProfileModel,
    CustomerStatus,
    UserModel,
    UserType,
)

_FIELD_DISPLAY_NAMES: dict[str, str] = {
    "email": "Email",
    "first_name": "First name",
    "last_name": "Last name",
    "password": "Password",
    "phone_number": "Phone number",
    "bio": "Bio",
    "address_line1": "Address line 1",
    "city": "City",
}


class UserAlreadyExistsError(Exception):
    def __init__(self, email: str) -> None:
        self.email = email
        super().__init__(f"User with email '{email}' already exists.")


class InvalidCredentialsError(Exception):
    def __init__(self) -> None:
        super().__init__("Invalid credentials")


class UserFieldEmptyError(ValueError):
    def __init__(self, field_name: str) -> None:
        self.field_name = field_name
        display_name = _FIELD_DISPLAY_NAMES.get(field_name, field_name)
        super().__init__(f"{display_name} cannot be empty.")


class UserTypeConfigurationError(ValueError):
    def __init__(self, *, user_type: UserType, is_admin: bool) -> None:
        super().__init__(
            "Invalid user type configuration: "
            f"user_type={user_type.value!r}, is_admin={is_admin!r}"
        )


class CleanerAverageRatingRangeError(ValueError):
    def __init__(self, average_rating: Decimal) -> None:
        super().__init__(
            f"Average rating must be between 0 and 5 (got {average_rating})."
        )


class CleanerHourlyRateError(ValueError):
    def __init__(self, hourly_rate_cents: int) -> None:
        super().__init__(
            "Hourly rate must be a positive integer amount in cents "
            f"(got {hourly_rate_cents})."
        )


class UserService(service.SQLAlchemyAsyncRepositoryService[UserModel]):
    class Repo(repository.SQLAlchemyAsyncRepository[UserModel]):
        model_type = UserModel

    repository_type = Repo

    @staticmethod
    def normalize_email(email: str) -> str:
        return email.strip().lower()

    @staticmethod
    def hash_password(password: str) -> str:
        return PasswordHasher().hash(password)

    @staticmethod
    def verify_password(password_hash: str, password: str) -> bool:
        ph = PasswordHasher()
        try:
            return bool(ph.verify(password_hash, password))
        except VerifyMismatchError, InvalidHash, VerificationError:
            return False
        except Exception:  # noqa: BLE001 # security boundary: do not leak verification errors
            return False

    @staticmethod
    def _require_non_empty(value: str, field_name: str) -> str:
        cleaned_value = value.strip()
        if not cleaned_value:
            raise UserFieldEmptyError(field_name)
        return cleaned_value

    @staticmethod
    def _validate_user_type_configuration(
        *, user_type: UserType, is_admin: bool
    ) -> None:
        if is_admin != (user_type is UserType.ADMIN):
            raise UserTypeConfigurationError(user_type=user_type, is_admin=is_admin)

    @staticmethod
    def _validate_average_rating(average_rating: Decimal | None) -> None:
        if average_rating is None:
            return
        if average_rating < 0 or average_rating > 5:
            raise CleanerAverageRatingRangeError(average_rating)

    @staticmethod
    def _validate_hourly_rate_cents(hourly_rate_cents: int | None) -> None:
        if hourly_rate_cents is None:
            return
        if hourly_rate_cents <= 0:
            raise CleanerHourlyRateError(hourly_rate_cents)

    @staticmethod
    def _is_user_email_unique_violation(exc: IntegrityError) -> bool:
        orig = exc.orig
        if getattr(orig, "sqlstate", None) != UniqueViolationError.sqlstate:
            return False

        constraint_name = getattr(orig, "constraint_name", None) or getattr(
            getattr(orig, "diag", None), "constraint_name", None
        )
        if constraint_name is None:
            # asyncpg normally includes the constraint name; fall back to
            # unique-only matching so duplicate-email races still map to a
            # user-facing error if metadata is missing.
            return True

        table_name = UserModel.__tablename__
        email_column = UserModel.__table__.c.email.name
        expected_constraint_names = {
            f"{table_name}_{email_column}_key",
            f"uq_{table_name}_{email_column}",
            f"ix_{table_name}_{email_column}",
        }
        return constraint_name in expected_constraint_names

    async def get_authenticated_user(self, user_id: int) -> UserModel | None:
        return await self.get_one_or_none(id=user_id)

    async def ensure_email_available(
        self,
        *,
        email: str,
        exclude_user_id: int | None = None,
    ) -> None:
        existing_user = await self.get_one_or_none(email=email)
        if existing_user is None:
            return
        if exclude_user_id is not None and existing_user.id == exclude_user_id:
            return
        raise UserAlreadyExistsError(email)

    async def create_user_account(
        self,
        *,
        db_session: AsyncSession,
        email: str,
        password: str,
        first_name: str,
        last_name: str,
        is_admin: bool = False,
        is_active: bool = True,
    ) -> UserModel:
        if is_admin:
            return await self.create_admin_account(
                db_session=db_session,
                email=email,
                password=password,
                first_name=first_name,
                last_name=last_name,
                is_active=is_active,
            )
        return await self.create_customer_account(
            db_session=db_session,
            email=email,
            password=password,
            first_name=first_name,
            last_name=last_name,
            is_active=is_active,
        )

    async def _create_account_with_optional_profile(
        self,
        *,
        db_session: AsyncSession,
        email: str,
        password: str,
        first_name: str,
        last_name: str,
        user_type: UserType,
        is_admin: bool,
        is_active: bool,
        customer_profile: CustomerProfileModel | None = None,
        cleaner_profile: CleanerProfileModel | None = None,
    ) -> UserModel:
        self._validate_user_type_configuration(user_type=user_type, is_admin=is_admin)
        if user_type is UserType.ADMIN and (
            customer_profile is not None or cleaner_profile is not None
        ):
            raise UserTypeConfigurationError(user_type=user_type, is_admin=is_admin)
        if user_type is UserType.CUSTOMER and (
            customer_profile is None or cleaner_profile is not None
        ):
            raise UserTypeConfigurationError(user_type=user_type, is_admin=is_admin)
        if user_type is UserType.CLEANER and (
            cleaner_profile is None or customer_profile is not None
        ):
            raise UserTypeConfigurationError(user_type=user_type, is_admin=is_admin)

        email_clean = self.normalize_email(email)
        try:
            await self.ensure_email_available(email=email_clean)
        except UserAlreadyExistsError:
            # End the transaction opened by the uniqueness pre-check query so
            # callers do not leak an idle transaction on early exits.
            await db_session.rollback()
            raise
        user = UserModel(
            email=email_clean,
            password_hash=self.hash_password(password),
            first_name=first_name,
            last_name=last_name,
            user_type=user_type,
            is_admin=is_admin,
            is_active=is_active,
        )
        if customer_profile is not None:
            user.customer_profile = customer_profile
        if cleaner_profile is not None:
            user.cleaner_profile = cleaner_profile

        try:
            db_session.add(user)
            await db_session.flush()
            address_service = AddressService(db_session)
            if customer_profile is not None:
                await address_service.ensure_customer_profile_owner(
                    customer_profile_id=customer_profile.id
                )
            if cleaner_profile is not None:
                await address_service.ensure_cleaner_profile_owner(
                    cleaner_profile_id=cleaner_profile.id
                )
            await db_session.commit()
        except IntegrityError as exc:
            await db_session.rollback()
            if self._is_user_email_unique_violation(exc):
                raise UserAlreadyExistsError(email_clean) from None
            raise
        else:
            return user

    async def create_customer_account(
        self,
        *,
        db_session: AsyncSession,
        email: str,
        password: str,
        first_name: str,
        last_name: str,
        is_active: bool = True,
        phone_number: str | None = None,
        profile_picture_url: str | None = None,
        status: CustomerStatus = CustomerStatus.ACTIVE,
    ) -> UserModel:
        return await self._create_account_with_optional_profile(
            db_session=db_session,
            email=email,
            password=password,
            first_name=first_name,
            last_name=last_name,
            user_type=UserType.CUSTOMER,
            is_admin=False,
            is_active=is_active,
            customer_profile=CustomerProfileModel(
                phone_number=phone_number,
                profile_picture_url=profile_picture_url,
                status=status,
            ),
        )

    async def create_customer_account_with_home_address(
        self,
        *,
        db_session: AsyncSession,
        email: str,
        password: str,
        first_name: str,
        last_name: str,
        phone_number: str,
        address_line1: str,
        city: str,
        state: str | None = None,
        postal_code: str | None = None,
        country_code: str = "US",
        formatted: str | None = None,
        home_details: str | None = None,
        is_active: bool = True,
        profile_picture_url: str | None = None,
        status: CustomerStatus = CustomerStatus.ACTIVE,
    ) -> UserModel:
        self._validate_user_type_configuration(
            user_type=UserType.CUSTOMER,
            is_admin=False,
        )
        email_clean = self.normalize_email(email)
        try:
            await self.ensure_email_available(email=email_clean)
        except UserAlreadyExistsError:
            # End the transaction opened by the uniqueness pre-check query so
            # callers do not leak an idle transaction on early exits.
            await db_session.rollback()
            raise
        customer_profile = CustomerProfileModel(
            phone_number=self._require_non_empty(phone_number, "phone_number"),
            profile_picture_url=profile_picture_url,
            status=status,
        )
        user = UserModel(
            email=email_clean,
            password_hash=self.hash_password(password),
            first_name=first_name,
            last_name=last_name,
            user_type=UserType.CUSTOMER,
            is_admin=False,
            is_active=is_active,
            customer_profile=customer_profile,
        )
        try:
            db_session.add(user)
            await db_session.flush()
            address_service = AddressService(db_session)
            owner = await address_service.ensure_customer_profile_owner(
                customer_profile_id=customer_profile.id
            )
            address = AddressModel(
                line1=self._require_non_empty(address_line1, "address_line1"),
                city=self._require_non_empty(city, "city"),
                state=state,
                postal_code=postal_code,
                country_code=(country_code.strip() or "US").upper(),
                formatted=formatted,
            )
            db_session.add(address)
            await db_session.flush()
            await address_service.add_assignment(
                address_owner_id=owner.id,
                address_id=address.id,
                label=AddressLabel.HOME,
                is_default=True,
                instructions=home_details,
            )
            await db_session.commit()
        except IntegrityError as exc:
            await db_session.rollback()
            if self._is_user_email_unique_violation(exc):
                raise UserAlreadyExistsError(email_clean) from None
            raise
        return user

    async def create_cleaner_account(
        self,
        *,
        db_session: AsyncSession,
        email: str,
        password: str,
        first_name: str,
        last_name: str,
        phone_number: str,
        background_check_status: CleanerBackgroundCheckStatus,
        identity_document_number: str,
        identity_document_picture_url: str,
        background_check_consent: bool,
        automated_identity_verification_at: datetime.datetime | None = None,
        automated_identity_verification_confidence: float | None = None,
        automated_identity_verification_summary: str | None = None,
        automated_identity_verification_is_government_identity_document: (
            bool | None
        ) = None,
        automated_identity_verification_document_is_legible: bool | None = None,
        automated_identity_verification_submitted_identity_number_matches: (
            bool | None
        ) = None,
        automated_identity_verification_detected_identity_document_number: (
            str | None
        ) = None,
        automated_identity_verification_applicant_name_matches: bool | None = None,
        automated_identity_verification_reasons: str | None = None,
        is_active: bool = True,
        profile_picture_url: str | None = None,
        average_rating: Decimal | None = None,
        bio: str | None = None,
        hourly_rate_cents: int | None = None,
    ) -> UserModel:
        self._validate_average_rating(average_rating)
        self._validate_hourly_rate_cents(hourly_rate_cents)
        return await self._create_account_with_optional_profile(
            db_session=db_session,
            email=email,
            password=password,
            first_name=first_name,
            last_name=last_name,
            user_type=UserType.CLEANER,
            is_admin=False,
            is_active=is_active,
            cleaner_profile=CleanerProfileModel(
                phone_number=self._require_non_empty(phone_number, "phone_number"),
                profile_picture_url=profile_picture_url,
                background_check_status=background_check_status,
                automated_identity_verification_at=(automated_identity_verification_at),
                automated_identity_verification_confidence=(
                    automated_identity_verification_confidence
                ),
                automated_identity_verification_summary=(
                    automated_identity_verification_summary
                ),
                automated_identity_verification_is_government_identity_document=(
                    automated_identity_verification_is_government_identity_document
                ),
                automated_identity_verification_document_is_legible=(
                    automated_identity_verification_document_is_legible
                ),
                automated_identity_verification_submitted_identity_number_matches=(
                    automated_identity_verification_submitted_identity_number_matches
                ),
                automated_identity_verification_detected_identity_document_number=(
                    automated_identity_verification_detected_identity_document_number
                ),
                automated_identity_verification_applicant_name_matches=(
                    automated_identity_verification_applicant_name_matches
                ),
                automated_identity_verification_reasons=(
                    automated_identity_verification_reasons
                ),
                identity_document_number=self._require_non_empty(
                    identity_document_number, "identity_document_number"
                ),
                identity_document_picture_url=self._require_non_empty(
                    identity_document_picture_url, "identity_document_picture_url"
                ),
                average_rating=average_rating,
                background_check_consent=background_check_consent,
                bio=bio,
                hourly_rate_cents=hourly_rate_cents,
            ),
        )

    async def create_admin_account(
        self,
        *,
        db_session: AsyncSession,
        email: str,
        password: str,
        first_name: str,
        last_name: str,
        is_active: bool = True,
    ) -> UserModel:
        return await self._create_account_with_optional_profile(
            db_session=db_session,
            email=email,
            password=password,
            first_name=first_name,
            last_name=last_name,
            user_type=UserType.ADMIN,
            is_admin=True,
            is_active=is_active,
        )

    async def authenticate_for_login(
        self,
        *,
        db_session: AsyncSession,
        email: str,
        password: str,
    ) -> tuple[UserModel, bool]:
        email_clean = self.normalize_email(email)
        if not email_clean or not password:
            raise InvalidCredentialsError

        user = await self.get_one_or_none(email=email_clean)
        if user is None or not user.is_active:
            raise InvalidCredentialsError

        if not self.verify_password(user.password_hash, password):
            raise InvalidCredentialsError

        reactivated = False
        if user.deleted_at is not None:
            user.deleted_at = None
            reactivated = True

        user.last_login_at = datetime.datetime.now(datetime.UTC)
        await db_session.commit()

        return user, reactivated

    async def apply_user_updates(
        self,
        *,
        db_session: AsyncSession,
        user: UserModel,
        email: str | None = None,
        first_name: str | None = None,
        last_name: str | None = None,
        password: str | None = None,
        phone_number: str | None = None,
        bio: str | None = None,
        hourly_rate_cents: int | None = None,
    ) -> UserModel:
        has_updates = False

        if email is not None:
            cleaned_email = self._require_non_empty(email, "email")
            if cleaned_email != user.email:
                await self.ensure_email_available(
                    email=cleaned_email,
                    exclude_user_id=user.id,
                )
            user.email = cleaned_email
            has_updates = True

        if first_name is not None:
            user.first_name = self._require_non_empty(first_name, "first_name")
            has_updates = True

        if last_name is not None:
            user.last_name = self._require_non_empty(last_name, "last_name")
            has_updates = True

        if password is not None:
            if not password:
                raise UserFieldEmptyError("password")
            user.password_hash = self.hash_password(password)
            has_updates = True

        if phone_number is not None:
            cleaned_phone_number = self._require_non_empty(
                phone_number,
                "phone_number",
            )
            if user.user_type is UserType.CLEANER:
                if user.cleaner_profile is None:
                    raise UserTypeConfigurationError(
                        user_type=user.user_type,
                        is_admin=user.is_admin,
                    )
                user.cleaner_profile.phone_number = cleaned_phone_number
                has_updates = True
            elif user.user_type is UserType.CUSTOMER:
                if user.customer_profile is None:
                    user.customer_profile = CustomerProfileModel(
                        phone_number=cleaned_phone_number,
                        status=CustomerStatus.ACTIVE,
                    )
                else:
                    user.customer_profile.phone_number = cleaned_phone_number
                has_updates = True

        if bio is not None and user.user_type is UserType.CLEANER:
            if user.cleaner_profile is None:
                raise UserTypeConfigurationError(
                    user_type=user.user_type,
                    is_admin=user.is_admin,
                )
            user.cleaner_profile.bio = bio.strip() or None
            has_updates = True

        if hourly_rate_cents is not None and user.user_type is UserType.CLEANER:
            if user.cleaner_profile is None:
                raise UserTypeConfigurationError(
                    user_type=user.user_type,
                    is_admin=user.is_admin,
                )
            self._validate_hourly_rate_cents(hourly_rate_cents)
            user.cleaner_profile.hourly_rate_cents = hourly_rate_cents
            has_updates = True

        if has_updates:
            await db_session.commit()

        return user

    async def set_profile_picture_url(
        self,
        *,
        db_session: AsyncSession,
        user: UserModel,
        profile_picture_url: str | None,
    ) -> UserModel:
        if user.user_type is UserType.CLEANER:
            if user.cleaner_profile is None:
                raise UserTypeConfigurationError(
                    user_type=user.user_type,
                    is_admin=user.is_admin,
                )
            user.cleaner_profile.profile_picture_url = profile_picture_url
        elif user.user_type is UserType.CUSTOMER:
            if user.customer_profile is None:
                user.customer_profile = CustomerProfileModel(
                    profile_picture_url=profile_picture_url,
                    status=CustomerStatus.ACTIVE,
                )
            else:
                user.customer_profile.profile_picture_url = profile_picture_url
        else:
            raise UserTypeConfigurationError(
                user_type=user.user_type,
                is_admin=user.is_admin,
            )

        await db_session.commit()
        return user

    async def soft_delete_user(
        self,
        *,
        db_session: AsyncSession,
        user: UserModel,
    ) -> None:
        user.soft_delete()
        await db_session.commit()
