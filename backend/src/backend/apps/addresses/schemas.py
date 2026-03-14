from msgspec import Struct

from backend.apps.addresses.models import AddressAssignmentModel, AddressLabel


class SavedAddressResponse(Struct):
    assignment_id: int
    label: AddressLabel
    is_default: bool
    address_line1: str
    city: str
    country_code: str
    address_line2: str | None = None
    state: str | None = None
    postal_code: str | None = None
    formatted: str | None = None
    address_instructions: str | None = None


class SavedAddressCreate(Struct):
    address_line1: str
    city: str
    state: str
    postal_code: str
    label: AddressLabel = AddressLabel.HOME
    address_line2: str | None = None
    country_code: str = "US"
    formatted: str | None = None
    address_instructions: str | None = None
    is_default: bool = False


class SavedAddressUpdate(Struct):
    address_line1: str
    city: str
    state: str
    postal_code: str
    label: AddressLabel = AddressLabel.HOME
    address_line2: str | None = None
    country_code: str = "US"
    formatted: str | None = None
    address_instructions: str | None = None
    is_default: bool = False


def to_saved_address_response(
    assignment: AddressAssignmentModel,
) -> SavedAddressResponse:
    address = assignment.address
    return SavedAddressResponse(
        assignment_id=assignment.id,
        label=assignment.label,
        is_default=assignment.is_default,
        address_line1=address.line1,
        address_line2=address.line2,
        city=address.city,
        state=address.state,
        postal_code=address.postal_code,
        country_code=address.country_code,
        formatted=address.formatted,
        address_instructions=assignment.instructions,
    )
