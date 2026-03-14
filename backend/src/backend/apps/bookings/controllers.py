from litestar import Controller, Request, get, post
from litestar.exceptions import HTTPException
from litestar.params import Parameter
from sqlalchemy.ext.asyncio import AsyncSession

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
from backend.apps.payments.services import (
    PaymentConfigurationError,
    PaymentOperationError,
    StripeService,
)
from backend.apps.users.models import UserModel
from backend.apps.users.services import UserService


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
        data: BookingCheckoutSessionRequest,
    ) -> BookingCheckoutSessionResponse:
        users_service = UserService(db_session)
        db_user = await _require_authenticated_user(request, users_service)
        try:
            return await BookingService(db_session).create_checkout_session(
                customer_user=db_user,
                data=data,
                stripe_service=self._build_stripe_service(),
            )
        except BookingAccessError as exc:
            raise HTTPException(status_code=403, detail=str(exc)) from None
        except BookingValidationError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from None
        except BookingConflictError as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from None
        except PaymentConfigurationError as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from None
        except PaymentOperationError as exc:
            raise HTTPException(status_code=502, detail=str(exc)) from None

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
