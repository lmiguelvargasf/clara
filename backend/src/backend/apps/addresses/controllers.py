from litestar import Controller, Request, get, patch, post
from litestar.exceptions import HTTPException
from litestar.params import Parameter
from sqlalchemy.ext.asyncio import AsyncSession

from backend.apps.addresses.schemas import (
    SavedAddressCreate,
    SavedAddressResponse,
    SavedAddressUpdate,
    to_saved_address_response,
)
from backend.apps.addresses.services import (
    AddressAssignmentNotFoundError,
    AddressConflictError,
    AddressService,
)
from backend.apps.users.models import CustomerProfileModel, UserModel, UserType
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


def _require_customer_profile(user: UserModel) -> CustomerProfileModel:
    if user.user_type is not UserType.CUSTOMER:
        raise HTTPException(
            status_code=403,
            detail="Saved addresses are only available to customers.",
        )
    if user.customer_profile is None:
        raise HTTPException(status_code=400, detail="Customer profile is missing.")
    return user.customer_profile


def _require_non_empty(value: str, field_name: str) -> str:
    cleaned_value = value.strip()
    if not cleaned_value:
        raise HTTPException(status_code=400, detail=f"{field_name} is required.")
    return cleaned_value


def _normalize_optional_text(value: str | None) -> str | None:
    if value is None:
        return None
    cleaned_value = value.strip()
    return cleaned_value or None


def _normalize_country_code(value: str) -> str:
    cleaned_value = _require_non_empty(value, "country_code").upper()
    if len(cleaned_value) != 2 or not cleaned_value.isalpha():
        raise HTTPException(
            status_code=400,
            detail="country_code must be a two-letter ISO country code.",
        )
    return cleaned_value


class AddressController(Controller):
    path = "/api/addresses"

    @get(path="/me")
    async def list_my_saved_addresses(
        self,
        request: Request,
        db_session: AsyncSession,
    ) -> list[SavedAddressResponse]:
        users_service = UserService(db_session)
        db_user = await _require_authenticated_user(request, users_service)
        customer_profile = _require_customer_profile(db_user)
        address_service = AddressService(db_session)
        assignments = await address_service.list_customer_profile_assignments(
            customer_profile_id=customer_profile.id
        )
        return [to_saved_address_response(assignment) for assignment in assignments]

    @post(path="/me", status_code=201)
    async def create_my_saved_address(
        self,
        request: Request,
        db_session: AsyncSession,
        data: SavedAddressCreate,
    ) -> SavedAddressResponse:
        users_service = UserService(db_session)
        db_user = await _require_authenticated_user(request, users_service)
        customer_profile = _require_customer_profile(db_user)
        address_service = AddressService(db_session)
        try:
            assignment = await address_service.create_customer_profile_address(
                customer_profile_id=customer_profile.id,
                label=data.label,
                line1=_require_non_empty(data.address_line1, "address_line1"),
                line2=_normalize_optional_text(data.address_line2),
                city=_require_non_empty(data.city, "city"),
                state=_require_non_empty(data.state, "state"),
                postal_code=_require_non_empty(data.postal_code, "postal_code"),
                country_code=_normalize_country_code(data.country_code),
                formatted=_normalize_optional_text(data.formatted),
                instructions=_normalize_optional_text(data.address_instructions),
                is_default=data.is_default,
            )
        except AddressConflictError as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from None
        return to_saved_address_response(assignment)

    @patch(path="/me/{assignment_id:int}")
    async def update_my_saved_address(
        self,
        request: Request,
        db_session: AsyncSession,
        data: SavedAddressUpdate,
        assignment_id: int = Parameter(title="Saved Address Assignment ID", ge=1),
    ) -> SavedAddressResponse:
        users_service = UserService(db_session)
        db_user = await _require_authenticated_user(request, users_service)
        customer_profile = _require_customer_profile(db_user)
        address_service = AddressService(db_session)
        try:
            assignment = await address_service.update_customer_profile_address(
                customer_profile_id=customer_profile.id,
                assignment_id=assignment_id,
                label=data.label,
                line1=_require_non_empty(data.address_line1, "address_line1"),
                line2=_normalize_optional_text(data.address_line2),
                city=_require_non_empty(data.city, "city"),
                state=_require_non_empty(data.state, "state"),
                postal_code=_require_non_empty(data.postal_code, "postal_code"),
                country_code=_normalize_country_code(data.country_code),
                formatted=_normalize_optional_text(data.formatted),
                instructions=_normalize_optional_text(data.address_instructions),
                is_default=data.is_default,
            )
        except AddressAssignmentNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from None
        except AddressConflictError as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from None
        return to_saved_address_response(assignment)
