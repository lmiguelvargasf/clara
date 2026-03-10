from collections.abc import Sequence

from starlette.requests import Request
from starlette_admin._types import RequestAction
from starlette_admin.contrib.sqla import ModelView
from starlette_admin.contrib.sqla.converters import BaseSQLAModelConverter
from starlette_admin.exceptions import FormValidationError
from starlette_admin.fields import BaseField

from backend.apps.users.models import CleanerProfileModel, UserType

from ._field_ordering import order_fields
from ._user_display_fields import insert_user_display_fields


class CleanerProfileAdminView(ModelView):
    label = "Cleaner Profiles"
    name = "Cleaner Profile"
    identity = "cleaner-profile"

    exclude_fields_from_create = (
        "automated_identity_verification_at",
        "automated_identity_verification_confidence",
        "automated_identity_verification_summary",
        "created_at",
        "updated_at",
    )
    exclude_fields_from_edit = (
        "automated_identity_verification_at",
        "automated_identity_verification_confidence",
        "automated_identity_verification_summary",
        "created_at",
        "updated_at",
    )

    searchable_fields = ("phone_number", "identity_document_number", "bio")
    sortable_fields = (
        "id",
        "background_check_status",
        "average_rating",
        "created_at",
        "updated_at",
    )
    list_fields_order = (
        "id",
        "user_first_name",
        "user_last_name",
        "user_email",
        "phone_number",
        "background_check_status",
        "identity_document_number",
        "average_rating",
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
        "average_rating",
        "background_check_consent",
        "background_check_status",
        "automated_identity_verification_at",
        "automated_identity_verification_confidence",
        "automated_identity_verification_summary",
        "identity_document_number",
        "identity_document_picture_url",
        "bio",
        "user_last_login_at",
        "created_at",
        "updated_at",
    )

    def __init__(
        self,
        model: type[CleanerProfileModel],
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
            if field.name == "background_check_status":
                field.label = "Application Status"

    def _configure_detail_fields(self) -> None:
        desired = set(self.detail_fields_order)
        for field in self.fields:
            field.exclude_from_detail = field.name not in desired
            if field.name == "user_last_login_at":
                field.label = "Last Login"
            if field.name == "background_check_status":
                field.label = "Application Status"
            if field.name == "automated_identity_verification_at":
                field.label = "Automated Review At"
            if field.name == "automated_identity_verification_confidence":
                field.label = "Automated Review Confidence"
            if field.name == "automated_identity_verification_summary":
                field.label = "Automated Review Summary"
            if field.name == "identity_document_picture_url":
                field.label = "Identity Document Object"
            if field.name == "profile_picture_url":
                field.label = "Profile Picture Object"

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
