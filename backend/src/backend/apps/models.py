from advanced_alchemy.base import metadata_registry

from backend.apps.users.models import CleanerProfileModel as CleanerProfileModel
from backend.apps.users.models import CustomerProfileModel as CustomerProfileModel
from backend.apps.users.models import UserModel as UserModel

metadata = metadata_registry[None]
