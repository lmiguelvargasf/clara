from starlette.requests import Request
from starlette_admin.contrib.sqla import ModelView

from backend.apps.addresses.models import AddressOwnerModel


class AddressOwnerAdminView(ModelView):
    label = "Address Owners"
    name = "Address Owner"
    identity = "address-owner"

    exclude_fields_from_create = ("created_at", "updated_at", "assignments")
    exclude_fields_from_edit = ("created_at", "updated_at", "assignments")

    searchable_fields = ("owner_kind",)
    sortable_fields = (
        "id",
        "owner_kind",
        "customer_profile_id",
        "cleaner_profile_id",
        "created_at",
        "updated_at",
    )

    def can_create(self, request: Request) -> bool:
        return False

    def can_edit(self, request: Request) -> bool:
        return False

    def can_delete(self, request: Request) -> bool:
        return False


view = AddressOwnerAdminView(AddressOwnerModel, icon="fa fa-project-diagram")
