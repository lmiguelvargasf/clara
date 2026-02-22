from starlette.requests import Request
from starlette_admin.contrib.sqla import ModelView
from starlette_admin.exceptions import FormValidationError

from backend.apps.users.models import CustomerProfileModel, UserType


class CustomerProfileAdminView(ModelView):
    label = "Customer Profiles"
    name = "Customer Profile"
    identity = "customer-profile"

    exclude_fields_from_create = ("created_at", "updated_at")
    exclude_fields_from_edit = ("created_at", "updated_at")

    searchable_fields = ("phone_number", "cleaning_address")
    sortable_fields = ("id", "status", "created_at", "updated_at")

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
