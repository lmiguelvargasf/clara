from starlette_admin.fields import RelationField

from .address import view as address_view
from .address_assignment import view as address_assignment_view
from .address_owner import view as address_owner_view
from .cleaner_profile import view as cleaner_profile_view
from .customer_profile import view as customer_profile_view
from .user import view as user_view

ADMIN_VIEWS = [
    user_view,
    customer_profile_view,
    cleaner_profile_view,
    address_view,
    address_assignment_view,
    address_owner_view,
]


def _sync_relation_field_identities() -> None:
    model_identity_map = {view.model: view.identity for view in ADMIN_VIEWS}

    for view in ADMIN_VIEWS:
        relationships = view.model.__mapper__.relationships
        for field in view.fields:
            if not isinstance(field, RelationField):
                continue

            relationship = relationships.get(field.name)
            if relationship is None:
                continue

            target_model = relationship.entity.class_
            target_identity = model_identity_map.get(target_model)
            if target_identity is None:
                continue

            field.identity = target_identity


_sync_relation_field_identities()
