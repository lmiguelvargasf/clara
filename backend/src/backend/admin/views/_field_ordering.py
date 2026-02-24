from collections.abc import Sequence

from starlette_admin.fields import BaseField


def order_fields(
    fields: Sequence[BaseField], ordered_names: Sequence[str]
) -> list[BaseField]:
    desired = set(ordered_names)
    fields_by_name = {field.name: field for field in fields}
    ordered_fields = [
        fields_by_name[name] for name in ordered_names if name in fields_by_name
    ]
    remaining_fields = [field for field in fields if field.name not in desired]
    return [*ordered_fields, *remaining_fields]
