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
