from advanced_alchemy.base import metadata_registry

from backend.apps.addresses.models import (
    AddressAssignmentModel as AddressAssignmentModel,
)
from backend.apps.addresses.models import AddressModel as AddressModel
from backend.apps.addresses.models import AddressOwnerModel as AddressOwnerModel
from backend.apps.availability.models import (
    AvailabilityOverrideModel as AvailabilityOverrideModel,
)
from backend.apps.availability.models import WeeklyScheduleModel as WeeklyScheduleModel
from backend.apps.users.models import CleanerProfileModel as CleanerProfileModel
from backend.apps.users.models import CustomerProfileModel as CustomerProfileModel
from backend.apps.users.models import UserModel as UserModel

metadata = metadata_registry[None]
