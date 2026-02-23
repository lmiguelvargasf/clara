from collections.abc import Sequence

from starlette.requests import Request
from starlette_admin._types import RequestAction
from starlette_admin.contrib.sqla import ModelView
from starlette_admin.contrib.sqla.converters import BaseSQLAModelConverter
from starlette_admin.exceptions import FormValidationError
from starlette_admin.fields import BaseField

from backend.apps.users.models import CustomerProfileModel, UserType

from ._user_display_fields import insert_user_display_fields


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

    @staticmethod
    def _order_fields(
        fields: Sequence[BaseField], ordered_names: Sequence[str]
    ) -> list[BaseField]:
        desired = set(ordered_names)
        fields_by_name = {field.name: field for field in fields}
        ordered_fields = [
            fields_by_name[name] for name in ordered_names if name in fields_by_name
        ]
        remaining_fields = [field for field in fields if field.name not in desired]
        return [*ordered_fields, *remaining_fields]

    def get_fields_list(
        self,
        request: Request,
        action: RequestAction = RequestAction.LIST,
    ) -> Sequence[BaseField]:
        fields = list(super().get_fields_list(request, action))
        if action is RequestAction.DETAIL:
            return self._order_fields(fields, self.detail_fields_order)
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
