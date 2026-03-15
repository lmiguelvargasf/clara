from collections.abc import Sequence
from html import escape
from urllib.parse import urlencode

from asyncpg.exceptions import ForeignKeyViolationError
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.requests import Request
from starlette_admin import action
from starlette_admin._types import RequestAction
from starlette_admin.actions import row_action
from starlette_admin.contrib.sqla import ModelView
from starlette_admin.contrib.sqla.converters import BaseSQLAModelConverter
from starlette_admin.exceptions import ActionFailed, FormValidationError
from starlette_admin.fields import BaseField

from backend.apps.bookings.models import BookingModel
from backend.apps.users.models import CustomerProfileModel, UserType

from ._field_ordering import order_fields
from ._user_display_fields import insert_user_display_fields

_ADMIN_SESSION_UNAVAILABLE = "Admin session is unavailable."
_CUSTOMER_PROFILE_USER_REQUIRED = "Customer profile is missing its associated user."
_DELETE_CUSTOMER_CONFIRMATION = (
    "Delete this customer account? This permanently deletes both the customer "
    "profile and the associated user."
)
_DELETE_SELECTED_CUSTOMERS_CONFIRMATION = (
    "Delete the selected customer accounts? This permanently deletes each "
    "customer profile and its associated user."
)
_DELETE_CUSTOMER_SUBMIT_TEXT = "Delete user and profile"
_DELETE_CUSTOMER_SUCCESS = "Customer account and profile were successfully deleted."
_BOOKING_ADMIN_IDENTITY = "booking"
_DELETE_CUSTOMER_RELATED_RECORDS_MESSAGE = (
    "This customer can't be deleted yet because it is still linked to other "
    "records. Delete those related records first, then try again."
)


def _format_customer_booking_delete_blocked_message(
    *,
    blocked_profiles: int,
    booking_count: int,
    booking_list_links: Sequence[str],
) -> str:
    booking_label = "booking" if booking_count == 1 else "bookings"
    linked_lists = ", ".join(booking_list_links)
    if blocked_profiles == 1:
        return (
            "This customer can't be deleted yet because they are attached to "
            f"{booking_count} existing {booking_label}. {linked_lists}, delete "
            f"{'that booking' if booking_count == 1 else 'those bookings'}, then try "
            "again."
        )

    customer_label = "customer" if blocked_profiles == 1 else "customers"
    return (
        "These customers can't be deleted yet because "
        f"{blocked_profiles} selected {customer_label} are attached to "
        f"{booking_count} existing {booking_label}. Open the filtered booking "
        f"lists: {linked_lists}. Delete those bookings first, then try again."
    )


class CustomerProfileAdminView(ModelView):
    label = "Customer Profiles"
    name = "Customer Profile"
    identity = "customer-profile"

    exclude_fields_from_detail = ("user", "address_owner", "user_is_active")
    exclude_fields_from_create = ("created_at", "updated_at")
    exclude_fields_from_edit = ("created_at", "updated_at")

    searchable_fields = ("phone_number",)
    sortable_fields = ("id", "status", "created_at", "updated_at")
    list_fields_order = (
        "id",
        "user_first_name",
        "user_last_name",
        "user_email",
        "phone_number",
        "status",
        "user_last_login_at",
        "created_at",
        "updated_at",
    )
    detail_fields_order = (
        "id",
        "user_first_name",
        "user_last_name",
        "user_email",
        "phone_number",
        "profile_picture_url",
        "status",
        "user_last_login_at",
        "created_at",
        "updated_at",
    )

    def __init__(
        self,
        model: type[CustomerProfileModel],
        icon: str | None = None,
        name: str | None = None,
        label: str | None = None,
        identity: str | None = None,
        converter: BaseSQLAModelConverter | None = None,
    ) -> None:
        super().__init__(model, icon, name, label, identity, converter)
        self.fields = insert_user_display_fields(list(self.fields))
        self._configure_list_fields()
        self._configure_detail_fields()

    def _configure_list_fields(self) -> None:
        desired = set(self.list_fields_order)
        fields_by_name = {field.name: field for field in self.fields}
        ordered_fields = [
            fields_by_name[name]
            for name in self.list_fields_order
            if name in fields_by_name
        ]
        remaining_fields = [field for field in self.fields if field.name not in desired]
        self.fields = [*ordered_fields, *remaining_fields]

        for field in self.fields:
            field.exclude_from_list = field.name not in desired
            if field.name == "user_last_login_at":
                field.label = "Last Login"

    def _configure_detail_fields(self) -> None:
        desired = set(self.detail_fields_order)
        for field in self.fields:
            field.exclude_from_detail = field.name not in desired
            if field.name == "user_last_login_at":
                field.label = "Last Login"

    def get_fields_list(
        self,
        request: Request,
        action: RequestAction = RequestAction.LIST,
    ) -> Sequence[BaseField]:
        fields = list(super().get_fields_list(request, action))
        if action is RequestAction.DETAIL:
            return order_fields(fields, self.detail_fields_order)
        return fields

    async def before_create(
        self, request: Request, data: dict[str, object], obj: CustomerProfileModel
    ) -> None:
        self._validate_user(obj)
        await super().before_create(request, data, obj)

    async def before_edit(
        self, request: Request, data: dict[str, object], obj: CustomerProfileModel
    ) -> None:
        self._validate_user(obj)
        await super().before_edit(request, data, obj)

    async def delete(self, request: Request, pks: list[object]) -> int:
        session = request.state.session
        if not isinstance(session, AsyncSession):
            raise ActionFailed(_ADMIN_SESSION_UNAVAILABLE)

        customer_profiles = await self.find_by_pks(request, pks)
        blocked_booking_counts: dict[int, int] = {}
        for customer_profile in customer_profiles:
            booking_ids = await self._list_booking_ids(
                session=session,
                customer_profile_id=customer_profile.id,
            )
            if not booking_ids:
                continue
            blocked_booking_counts[customer_profile.id] = len(booking_ids)

        if blocked_booking_counts:
            raise ActionFailed(
                _format_customer_booking_delete_blocked_message(
                    blocked_profiles=len(blocked_booking_counts),
                    booking_count=sum(blocked_booking_counts.values()),
                    booking_list_links=self._build_booking_list_links(
                        request=request,
                        customer_profile_ids=tuple(blocked_booking_counts.keys()),
                    ),
                )
            )

        for customer_profile in customer_profiles:
            await self.before_delete(request, customer_profile)
            user = customer_profile.user
            if user is None:
                raise ActionFailed(_CUSTOMER_PROFILE_USER_REQUIRED)
            await session.delete(user)

        try:
            await session.commit()
        except IntegrityError as exc:
            await session.rollback()
            if self._is_related_record_violation(exc):
                raise ActionFailed(_DELETE_CUSTOMER_RELATED_RECORDS_MESSAGE) from None
            raise

        for customer_profile in customer_profiles:
            await self.after_delete(request, customer_profile)
        return len(customer_profiles)

    @staticmethod
    async def _list_booking_ids(
        *,
        session: AsyncSession,
        customer_profile_id: int,
    ) -> list[int]:
        rows = await session.scalars(
            select(BookingModel.id)
            .where(BookingModel.customer_profile_id == customer_profile_id)
            .order_by(BookingModel.id.asc())
        )
        return list(rows)

    @staticmethod
    def _build_booking_list_links(
        *,
        request: Request,
        customer_profile_ids: Sequence[int],
    ) -> list[str]:
        list_route = f"{request.app.state.ROUTE_NAME}:list"
        links: list[str] = []
        for customer_profile_id in customer_profile_ids:
            list_url = request.url_for(
                list_route,
                identity=_BOOKING_ADMIN_IDENTITY,
            )
            query = urlencode({"customer_profile_id": customer_profile_id})
            links.append(
                f'<a href="{escape(f"{list_url}?{query}")}" class="alert-link">'
                f"View customer #{customer_profile_id} bookings in admin</a>"
            )
        return links

    @staticmethod
    def _is_related_record_violation(exc: IntegrityError) -> bool:
        return getattr(exc.orig, "sqlstate", None) == ForeignKeyViolationError.sqlstate

    @action(
        name="delete",
        text="Delete",
        confirmation=_DELETE_SELECTED_CUSTOMERS_CONFIRMATION,
        submit_btn_text=_DELETE_CUSTOMER_SUBMIT_TEXT,
        submit_btn_class="btn-danger",
        icon_class="fa-solid fa-trash",
    )
    async def delete_action(self, request: Request, pks: list[object]) -> str:
        affected_rows = await self.delete(request, pks)
        if affected_rows == 1:
            return _DELETE_CUSTOMER_SUCCESS
        return (
            f"{affected_rows} customer accounts and profiles were successfully deleted."
        )

    @row_action(
        name="delete",
        text="Delete",
        confirmation=_DELETE_CUSTOMER_CONFIRMATION,
        icon_class="fa-solid fa-trash",
        submit_btn_text=_DELETE_CUSTOMER_SUBMIT_TEXT,
        submit_btn_class="btn-danger",
        action_btn_class="btn-danger",
    )
    async def row_action_3_delete(self, request: Request, pk: object) -> str:
        await self.delete(request, [pk])
        return _DELETE_CUSTOMER_SUCCESS

    @staticmethod
    def _validate_user(obj: CustomerProfileModel) -> None:
        user = obj.user
        if user is None:
            raise FormValidationError({"user": "A user is required."})
        if user.user_type is not UserType.CUSTOMER or user.is_admin:
            raise FormValidationError(
                {
                    "user": (
                        "Customer profiles can only be assigned to non-admin users "
                        "with user type 'customer'."
                    )
                }
            )


view = CustomerProfileAdminView(CustomerProfileModel, icon="fa fa-address-card")
