from .cleaner_profile import view as cleaner_profile_view
from .customer_profile import view as customer_profile_view
from .user import view as user_view

ADMIN_VIEWS = [
    user_view,
    customer_profile_view,
    cleaner_profile_view,
]
