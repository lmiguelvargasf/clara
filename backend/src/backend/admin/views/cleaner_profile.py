from starlette.requests import Request
from starlette_admin.contrib.sqla import ModelView
from starlette_admin.exceptions import FormValidationError

from backend.apps.users.models import CleanerProfileModel, UserType


class CleanerProfileAdminView(ModelView):
    label = "Cleaner Profiles"
    name = "Cleaner Profile"
    identity = "cleaner-profile"

    exclude_fields_from_create = ("created_at", "updated_at")
    exclude_fields_from_edit = ("created_at", "updated_at")

    searchable_fields = ("phone_number", "identity_document_number", "bio")
    sortable_fields = (
        "id",
        "background_check_status",
        "average_rating",
        "created_at",
        "updated_at",
    )

    async def before_create(
        self, request: Request, data: dict[str, object], obj: CleanerProfileModel
    ) -> None:
        self._validate_user(obj)
        await super().before_create(request, data, obj)

    async def before_edit(
        self, request: Request, data: dict[str, object], obj: CleanerProfileModel
    ) -> None:
        self._validate_user(obj)
        await super().before_edit(request, data, obj)

    @staticmethod
    def _validate_user(obj: CleanerProfileModel) -> None:
        user = obj.user
        if user is None:
            raise FormValidationError({"user": "A user is required."})
        if user.user_type is not UserType.CLEANER or user.is_admin:
            raise FormValidationError(
                {
                    "user": (
                        "Cleaner profiles can only be assigned to non-admin users "
                        "with user type 'cleaner'."
                    )
                }
            )


view = CleanerProfileAdminView(CleanerProfileModel, icon="fa fa-id-badge")
