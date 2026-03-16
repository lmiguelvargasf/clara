import json
import re
from collections.abc import Iterable, Mapping

from litestar import Controller, Request, Response, get, post
from litestar.datastructures import UploadFile
from litestar.exceptions import HTTPException
from litestar.params import Parameter
from sqlalchemy.ext.asyncio import AsyncSession

from backend.apps.bookings.photo_storage import (
    BookingPhotoNotFoundError,
    BookingPhotoStorage,
)
from backend.apps.bookings.schemas import (
    AssignedBookingResponse,
    BookableCleanerResponse,
    BookingCheckoutSessionRequest,
    BookingCheckoutSessionResponse,
    BookingSummaryResponse,
)
from backend.apps.bookings.services import (
    BookingAccessError,
    BookingConflictError,
    BookingNotFoundError,
    BookingService,
    BookingValidationError,
)
from backend.apps.cleaner_onboarding.services import (
    CleanerOnboardingConfigurationError,
    CleanerOnboardingUploadError,
)
from backend.apps.payments.services import (
    PaymentConfigurationError,
    PaymentOperationError,
    StripeService,
)
from backend.apps.users.models import UserModel
from backend.apps.users.services import UserService

_PHOTO_UPLOAD_KEY_PATTERN = re.compile(r"^photo_(\d+)$")


def _require_user(request: Request) -> UserModel:
    user = request.user
    if not isinstance(user, UserModel):
        raise HTTPException(status_code=401, detail="User is not authenticated")
    return user


async def _require_authenticated_user(
    request: Request,
    users_service: UserService,
) -> UserModel:
    user = _require_user(request)
    db_user = await users_service.get_authenticated_user(user.id)
    if db_user is None:
        raise HTTPException(status_code=401, detail="User is not authenticated")
    return db_user


class BookingController(Controller):
    path = "/api/bookings"

    @staticmethod
    def _build_stripe_service() -> StripeService:
        return StripeService()

    @staticmethod
    def _build_photo_storage() -> BookingPhotoStorage:
        return BookingPhotoStorage()

    @staticmethod
    def _parse_checkout_session_json(body: bytes) -> BookingCheckoutSessionRequest:
        try:
            payload = json.loads(body)
        except json.JSONDecodeError:
            raise HTTPException(
                status_code=400,
                detail="Checkout request body must be valid JSON.",
            ) from None
        if not isinstance(payload, dict):
            raise HTTPException(
                status_code=400,
                detail="Checkout request body must be a JSON object.",
            )
        try:
            return BookingCheckoutSessionRequest(**payload)
        except TypeError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from None

    @staticmethod
    def _require_form_text(form: Mapping[str, object], key: str) -> str:
        value = form.get(key)
        if not isinstance(value, str):
            raise HTTPException(status_code=400, detail=f"{key} is required.")
        return value

    @staticmethod
    def _iter_form_items(form: object) -> Iterable[tuple[object, object]]:
        items = getattr(form, "multi_items", None)
        if callable(items):
            return items()
        items = getattr(form, "items", None)
        if callable(items):
            return items()
        if isinstance(form, Mapping):
            return form.items()
        return ()

    @classmethod
    def _parse_photo_uploads(cls, form: Mapping[str, object]) -> list[UploadFile]:
        numbered_uploads: list[tuple[int, UploadFile]] = []
        for raw_key, raw_value in cls._iter_form_items(form):
            if not isinstance(raw_key, str):
                continue
            match = _PHOTO_UPLOAD_KEY_PATTERN.match(raw_key)
            if match is None:
                continue
            if not isinstance(raw_value, UploadFile):
                raise HTTPException(
                    status_code=400,
                    detail=f"{raw_key} must be a file upload.",
                )
            numbered_uploads.append((int(match.group(1)), raw_value))

        if numbered_uploads:
            numbered_uploads.sort(key=lambda entry: entry[0])
            return [upload for _, upload in numbered_uploads]

        photo = form.get("photo")
        if photo is None:
            return []
        if not isinstance(photo, UploadFile):
            raise HTTPException(status_code=400, detail="photo must be a file upload.")
        return [photo]

    @classmethod
    def _parse_checkout_session_form(
        cls,
        form: Mapping[str, object],
    ) -> tuple[BookingCheckoutSessionRequest, list[UploadFile]]:
        def parse_optional_text(key: str) -> str | None:
            value = form.get(key)
            if value is None:
                return None
            if not isinstance(value, str):
                raise HTTPException(status_code=400, detail=f"{key} must be text.")
            return value

        def parse_required_int(key: str) -> int:
            value = cls._require_form_text(form, key)
            try:
                return int(value)
            except ValueError:
                raise HTTPException(
                    status_code=400,
                    detail=f"{key} must be an integer.",
                ) from None

        return (
            BookingCheckoutSessionRequest(
                cleaner_id=parse_required_int("cleaner_id"),
                service_date=cls._require_form_text(form, "service_date"),
                start_hour=parse_required_int("start_hour"),
                end_hour=parse_required_int("end_hour"),
                address_line1=cls._require_form_text(form, "address_line1"),
                city=cls._require_form_text(form, "city"),
                state=cls._require_form_text(form, "state"),
                postal_code=cls._require_form_text(form, "postal_code"),
                address_line2=parse_optional_text("address_line2"),
                country_code=parse_optional_text("country_code") or "US",
                formatted=parse_optional_text("formatted"),
                address_instructions=parse_optional_text("address_instructions"),
                notes=parse_optional_text("notes"),
                cleaning_estimate_receipt=parse_optional_text(
                    "cleaning_estimate_receipt"
                ),
            ),
            cls._parse_photo_uploads(form),
        )

    @get(path="/bookable-cleaners")
    async def list_bookable_cleaners(
        self,
        request: Request,
        db_session: AsyncSession,
    ) -> list[BookableCleanerResponse]:
        users_service = UserService(db_session)
        await _require_authenticated_user(request, users_service)
        return await BookingService(db_session).list_bookable_cleaners()

    @post(path="/checkout-session", status_code=200)
    async def create_checkout_session(
        self,
        request: Request,
        db_session: AsyncSession,
    ) -> BookingCheckoutSessionResponse:
        users_service = UserService(db_session)
        db_user = await _require_authenticated_user(request, users_service)
        form = None
        try:
            content_type = (request.headers.get("content-type") or "").lower()
            if "multipart/form-data" in content_type:
                form = await request.form()
                data, photo_uploads = self._parse_checkout_session_form(form)
            else:
                data = self._parse_checkout_session_json(await request.body())
                photo_uploads = []
            return await BookingService(db_session).create_checkout_session(
                customer_user=db_user,
                data=data,
                stripe_service=self._build_stripe_service(),
                photo_uploads=photo_uploads,
                photo_storage=self._build_photo_storage() if photo_uploads else None,
            )
        except BookingAccessError as exc:
            raise HTTPException(status_code=403, detail=str(exc)) from None
        except BookingValidationError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from None
        except BookingConflictError as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from None
        except CleanerOnboardingConfigurationError as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from None
        except CleanerOnboardingUploadError as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from None
        except PaymentConfigurationError as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from None
        except PaymentOperationError as exc:
            raise HTTPException(status_code=502, detail=str(exc)) from None
        finally:
            if form is not None:
                await form.close()

    @get(path="/me")
    async def list_my_bookings(
        self,
        request: Request,
        db_session: AsyncSession,
    ) -> list[BookingSummaryResponse]:
        users_service = UserService(db_session)
        db_user = await _require_authenticated_user(request, users_service)
        try:
            return await BookingService(db_session).list_customer_bookings(
                customer_user=db_user
            )
        except BookingAccessError as exc:
            raise HTTPException(status_code=403, detail=str(exc)) from None

    @get(path="/me/{booking_id:int}")
    async def get_my_booking(
        self,
        request: Request,
        db_session: AsyncSession,
        booking_id: int = Parameter(title="Booking ID", ge=1),
    ) -> BookingSummaryResponse:
        users_service = UserService(db_session)
        db_user = await _require_authenticated_user(request, users_service)
        try:
            return await BookingService(db_session).get_customer_booking(
                customer_user=db_user,
                booking_id=booking_id,
            )
        except BookingAccessError as exc:
            raise HTTPException(status_code=403, detail=str(exc)) from None
        except BookingNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from None

    @get(path="/me/{booking_id:int}/photo")
    async def get_my_booking_photo(
        self,
        request: Request,
        db_session: AsyncSession,
        booking_id: int = Parameter(title="Booking ID", ge=1),
    ) -> Response[bytes]:
        users_service = UserService(db_session)
        db_user = await _require_authenticated_user(request, users_service)
        try:
            storage_uri = await BookingService(
                db_session
            ).get_customer_booking_photo_storage_uri(
                customer_user=db_user,
                booking_id=booking_id,
            )
            payload, media_type = await self._build_photo_storage().read_photo(
                storage_uri
            )
        except BookingAccessError as exc:
            raise HTTPException(status_code=403, detail=str(exc)) from None
        except (BookingNotFoundError, BookingPhotoNotFoundError) as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from None
        except (
            CleanerOnboardingConfigurationError,
            CleanerOnboardingUploadError,
        ) as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from None

        return Response(
            payload,
            media_type=media_type,
            headers={"Cache-Control": "private, max-age=0, must-revalidate"},
            status_code=200,
        )

    @get(path="/assigned")
    async def list_assigned_bookings(
        self,
        request: Request,
        db_session: AsyncSession,
    ) -> list[AssignedBookingResponse]:
        users_service = UserService(db_session)
        db_user = await _require_authenticated_user(request, users_service)
        try:
            return await BookingService(db_session).list_assigned_bookings(
                cleaner_user=db_user
            )
        except BookingAccessError as exc:
            raise HTTPException(status_code=403, detail=str(exc)) from None

    @get(path="/assigned/{booking_id:int}")
    async def get_assigned_booking(
        self,
        request: Request,
        db_session: AsyncSession,
        booking_id: int = Parameter(title="Booking ID", ge=1),
    ) -> AssignedBookingResponse:
        users_service = UserService(db_session)
        db_user = await _require_authenticated_user(request, users_service)
        try:
            return await BookingService(db_session).get_assigned_booking(
                cleaner_user=db_user,
                booking_id=booking_id,
            )
        except BookingAccessError as exc:
            raise HTTPException(status_code=403, detail=str(exc)) from None
        except BookingNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from None

    @post(path="/{booking_id:int}/complete", status_code=200)
    async def complete_booking(
        self,
        request: Request,
        db_session: AsyncSession,
        booking_id: int = Parameter(title="Booking ID", ge=1),
    ) -> AssignedBookingResponse:
        users_service = UserService(db_session)
        db_user = await _require_authenticated_user(request, users_service)
        try:
            return await BookingService(db_session).complete_booking(
                cleaner_user=db_user,
                booking_id=booking_id,
                stripe_service=self._build_stripe_service(),
            )
        except BookingAccessError as exc:
            raise HTTPException(status_code=403, detail=str(exc)) from None
        except BookingValidationError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from None
        except BookingNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from None
