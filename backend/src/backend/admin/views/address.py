from sqlalchemy.sql.elements import ColumnElement
from starlette_admin import StringField
from starlette_admin.contrib.sqla import ModelView
from starlette_admin.contrib.sqla.converters import (
    ModelConverter,
)

from backend.apps.addresses.models import AddressModel


class AddressAdminModelConverter(ModelConverter):
    def __init__(self) -> None:
        super().__init__()
        self.converters["geoalchemy2.types.Geography"] = self.conv_geography
        self.converters["Geography"] = self.conv_geography

    def conv_geography(
        self,
        *,
        name: str,
        column: ColumnElement,
        **kwargs: object,
    ) -> StringField:
        return StringField(
            **self._field_common(name=name, column=column, **kwargs),
            read_only=True,
            searchable=False,
            orderable=False,
            exclude_from_create=True,
            exclude_from_edit=True,
        )


class AddressAdminView(ModelView):
    label = "Addresses"
    name = "Address"
    identity = "address"

    exclude_fields_from_create = (
        "created_at",
        "updated_at",
        "deleted_at",
        "assignments",
    )
    exclude_fields_from_edit = ("created_at", "updated_at", "deleted_at", "assignments")
    exclude_fields_from_list = ("formatted", "location", "assignments")

    searchable_fields = ("line1", "line2", "line3", "city", "state", "postal_code")
    sortable_fields = (
        "id",
        "city",
        "state",
        "postal_code",
        "country_code",
        "created_at",
        "updated_at",
        "deleted_at",
    )


view = AddressAdminView(
    AddressModel,
    icon="fa fa-map-marker-alt",
    converter=AddressAdminModelConverter(),
)
