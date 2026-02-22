from starlette_admin.contrib.sqla import ModelView

from backend.apps.addresses.models import AddressAssignmentModel


class AddressAssignmentAdminView(ModelView):
    label = "Address Assignments"
    name = "Address Assignment"
    identity = "address-assignment"

    exclude_fields_from_create = ("created_at", "updated_at")
    exclude_fields_from_edit = ("created_at", "updated_at")

    searchable_fields = ("instructions",)
    sortable_fields = ("id", "label", "is_default", "created_at", "updated_at")


view = AddressAssignmentAdminView(AddressAssignmentModel, icon="fa fa-link")
