from collections.abc import Sequence

from sqlalchemy.sql import Select
from starlette.requests import Request
from starlette_admin import PasswordField, action
from starlette_admin._types import RequestAction
from starlette_admin.contrib.sqla import ModelView
from starlette_admin.contrib.sqla.converters import BaseSQLAModelConverter
from starlette_admin.exceptions import FormValidationError
from starlette_admin.fields import BaseField

from backend.apps.users.models import CustomerProfileModel, UserModel, UserType
from backend.apps.users.services import UserService
from backend.apps.users.tasks import deactivate_inactive_users


class UserAdminView(ModelView):
    label = "Admin Users"
    name = "Admin User"
    identity = "admin-users"

    exclude_fields_from_list = (
        "password_hash",
        "user_type",
        "is_admin",
        "customer_profile",
        "cleaner_profile",
    )
    exclude_fields_from_detail = (
        "password_hash",
        "user_type",
        "is_admin",
        "customer_profile",
        "cleaner_profile",
    )
    exclude_fields_from_create = (
        "user_type",
        "is_admin",
        "customer_profile",
        "cleaner_profile",
        "created_at",
        "updated_at",
        "deleted_at",
        "last_login_at",
    )
    exclude_fields_from_edit = (
        "password_hash",
        "user_type",
        "is_admin",
        "customer_profile",
        "cleaner_profile",
        "created_at",
        "updated_at",
        "deleted_at",
        "last_login_at",
    )

    searchable_fields = ("email", "first_name", "last_name")
    sortable_fields = (
        "id",
        "email",
        "first_name",
        "last_name",
        "is_admin",
        "is_active",
        "created_at",
        "updated_at",
    )
    detail_fields_order = (
        "id",
        "email",
        "first_name",
        "last_name",
        "last_login_at",
        "created_at",
        "updated_at",
        "deleted_at",
    )

    @staticmethod
    def _apply_admin_scope(request: Request, statement: Select) -> Select:
        # Keep relation select2 lookups for other admin views working by only
        # filtering the dedicated Admin Users view pages and list API.
        action_name = getattr(getattr(request.state, "action", None), "name", None)
        if action_name == "API":
            return statement
        return statement.where(UserModel.is_admin.is_(True))

    def get_details_query(self, request: Request) -> Select:
        return self._apply_admin_scope(request, super().get_details_query(request))

    def get_list_query(self, request: Request) -> Select:
        return self._apply_admin_scope(request, super().get_list_query(request))

    def get_count_query(self, request: Request) -> Select:
        return self._apply_admin_scope(request, super().get_count_query(request))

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

    def __init__(
        self,
        model: type[UserModel],
        icon: str | None = None,
        name: str | None = None,
        label: str | None = None,
        identity: str | None = None,
        converter: BaseSQLAModelConverter | None = None,
    ) -> None:
        super().__init__(model, icon, name, label, identity, converter)
        self.fields = [
            (
                PasswordField(
                    "password_hash",
                    label="Password",
                    required=True,
                    exclude_from_list=True,
                    exclude_from_detail=True,
                    exclude_from_edit=True,
                    help_text="Raw password. It is hashed before being stored.",
                )
                if field.name == "password_hash"
                else field
            )
            for field in self.fields
        ]
        self.fields = sorted(self.fields, key=lambda field: (field.name != "id",))

    @staticmethod
    def _coerce_user_type(value: object | None) -> UserType:
        if isinstance(value, UserType):
            return value
        if isinstance(value, str):
            try:
                return UserType(value)
            except ValueError as exc:
                raise FormValidationError({"user_type": "Invalid user type."}) from exc
        raise FormValidationError({"user_type": "User type is required."})

    async def validate(self, request: Request, data: dict[str, object]) -> None:
        if request.state.action.name == "CREATE":
            password = data.get("password_hash")
            if not isinstance(password, str) or not password.strip():
                raise FormValidationError(
                    {"password_hash": "Password is required when creating a user."}
                )

        if "user_type" in data:
            self._coerce_user_type(data.get("user_type"))

        await super().validate(request, data)

    async def before_create(
        self, request: Request, data: dict[str, object], obj: UserModel
    ) -> None:
        obj.user_type = UserType.ADMIN
        user_type = self._coerce_user_type(obj.user_type)
        obj.user_type = user_type
        obj.is_admin = user_type is UserType.ADMIN

        if user_type is UserType.ADMIN and (
            obj.customer_profile is not None or obj.cleaner_profile is not None
        ):
            raise FormValidationError(
                {"user_type": "Admin users cannot have customer or cleaner profiles."}
            )
        if user_type is UserType.CUSTOMER:
            if obj.cleaner_profile is not None:
                raise FormValidationError(
                    {"user_type": "Customer users cannot have a cleaner profile."}
                )
            if obj.customer_profile is None:
                obj.customer_profile = CustomerProfileModel()
        if user_type is UserType.CLEANER and obj.customer_profile is not None:
            raise FormValidationError(
                {"user_type": "Cleaner users cannot have a customer profile."}
            )

        obj.password_hash = UserService.hash_password(obj.password_hash)
        await super().before_create(request, data, obj)

    async def before_edit(
        self, request: Request, data: dict[str, object], obj: UserModel
    ) -> None:
        obj.user_type = UserType.ADMIN
        user_type = self._coerce_user_type(obj.user_type)
        obj.user_type = user_type
        obj.is_admin = user_type is UserType.ADMIN
        if obj.customer_profile is not None or obj.cleaner_profile is not None:
            raise FormValidationError(
                {"user_type": "Admin users cannot have customer or cleaner profiles."}
            )
        await super().before_edit(request, data, obj)

    @action(
        name="run_inactivity_sweep",
        text="Run Inactivity Sweep",
        confirmation=(
            "This will trigger a background task to deactivate selected users "
            "that haven't logged in for the configured cutoff days."
        ),
        submit_btn_text="Run Sweep",
        submit_btn_class="btn-danger",
    )
    async def run_inactivity_sweep(self, request: Request, pks: list[object]) -> str:
        # pks is a list of selected primary keys (ids)
        user_ids = [int(str(pk)) for pk in pks] if pks else None

        deactivate_inactive_users.delay(user_ids=user_ids)

        if user_ids:
            return f"Inactivity sweep queued for {len(user_ids)} selected users."
        return "Inactivity sweep task has been queued for all users."


view = UserAdminView(UserModel, icon="fa fa-user")
