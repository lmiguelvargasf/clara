from geoalchemy2.elements import WKBElement, WKTElement
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from backend.apps.addresses.models import (
    AddressAssignmentModel,
    AddressLabel,
    AddressModel,
    AddressOwnerKind,
    AddressOwnerModel,
)


class AddressError(ValueError):
    """Base address domain error."""


class AddressCoordinatePairError(AddressError):
    def __init__(self) -> None:
        super().__init__(
            "Latitude and longitude must both be provided or both omitted."
        )


class AddressCoordinateRangeError(AddressError):
    def __init__(self, *, field_name: str, value: float) -> None:
        super().__init__(f"{field_name} out of range: {value}")


class AddressOwnerNotFoundError(AddressError):
    def __init__(self, *, address_owner_id: int) -> None:
        super().__init__(f"Address owner not found: {address_owner_id}")


class AddressAssignmentNotFoundError(AddressError):
    def __init__(self, *, assignment_id: int) -> None:
        super().__init__(f"Address assignment not found: {assignment_id}")


class AddressConflictError(AddressError):
    def __init__(self) -> None:
        super().__init__(
            "Saved address could not be saved because another change conflicted."
        )


class AddressService:
    def __init__(self, db_session: AsyncSession) -> None:
        self.db_session = db_session

    async def get_customer_profile_owner(
        self,
        *,
        customer_profile_id: int,
    ) -> AddressOwnerModel | None:
        return await self.db_session.scalar(
            select(AddressOwnerModel).where(
                AddressOwnerModel.customer_profile_id == customer_profile_id
            )
        )

    async def ensure_customer_profile_owner(
        self,
        *,
        customer_profile_id: int,
    ) -> AddressOwnerModel:
        owner = await self.get_customer_profile_owner(
            customer_profile_id=customer_profile_id
        )
        if owner is not None:
            return owner

        owner = AddressOwnerModel(
            owner_kind=AddressOwnerKind.CUSTOMER_PROFILE,
            customer_profile_id=customer_profile_id,
        )
        self.db_session.add(owner)
        await self.db_session.flush()
        return owner

    async def ensure_cleaner_profile_owner(
        self,
        *,
        cleaner_profile_id: int,
    ) -> AddressOwnerModel:
        owner = await self.db_session.scalar(
            select(AddressOwnerModel).where(
                AddressOwnerModel.cleaner_profile_id == cleaner_profile_id
            )
        )
        if owner is not None:
            return owner

        owner = AddressOwnerModel(
            owner_kind=AddressOwnerKind.CLEANER_PROFILE,
            cleaner_profile_id=cleaner_profile_id,
        )
        self.db_session.add(owner)
        await self.db_session.flush()
        return owner

    async def list_assignments_for_owner(
        self,
        *,
        address_owner_id: int,
    ) -> list[AddressAssignmentModel]:
        assignments = await self.db_session.scalars(
            select(AddressAssignmentModel)
            .where(AddressAssignmentModel.address_owner_id == address_owner_id)
            .order_by(
                AddressAssignmentModel.is_default.desc(), AddressAssignmentModel.id
            )
        )
        return list(assignments)

    async def list_customer_profile_assignments(
        self,
        *,
        customer_profile_id: int,
    ) -> list[AddressAssignmentModel]:
        owner = await self.get_customer_profile_owner(
            customer_profile_id=customer_profile_id
        )
        if owner is None:
            return []
        return await self.list_assignments_for_owner(address_owner_id=owner.id)

    async def get_customer_profile_assignment(
        self,
        *,
        customer_profile_id: int,
        assignment_id: int,
    ) -> AddressAssignmentModel | None:
        return await self.db_session.scalar(
            select(AddressAssignmentModel)
            .join(
                AddressOwnerModel,
                AddressAssignmentModel.address_owner_id == AddressOwnerModel.id,
            )
            .where(
                AddressAssignmentModel.id == assignment_id,
                AddressOwnerModel.customer_profile_id == customer_profile_id,
            )
        )

    async def add_assignment(
        self,
        *,
        address_owner_id: int,
        address_id: int,
        label: AddressLabel = AddressLabel.OTHER,
        is_default: bool = False,
        instructions: str | None = None,
    ) -> AddressAssignmentModel:
        await self._require_owner(address_owner_id=address_owner_id)
        if is_default:
            await self._clear_owner_default(address_owner_id=address_owner_id)

        assignment = AddressAssignmentModel(
            address_owner_id=address_owner_id,
            address_id=address_id,
            label=label,
            is_default=is_default,
            instructions=instructions,
        )
        self.db_session.add(assignment)
        await self.db_session.flush()
        return assignment

    async def create_customer_profile_address(
        self,
        *,
        customer_profile_id: int,
        label: AddressLabel,
        line1: str,
        line2: str | None,
        city: str,
        state: str,
        postal_code: str,
        country_code: str,
        formatted: str | None,
        instructions: str | None,
        is_default: bool,
    ) -> AddressAssignmentModel:
        try:
            owner = await self.ensure_customer_profile_owner(
                customer_profile_id=customer_profile_id
            )
            existing_assignments = await self.list_assignments_for_owner(
                address_owner_id=owner.id
            )
            address = AddressModel(
                line1=line1,
                line2=line2,
                city=city,
                state=state,
                postal_code=postal_code,
                country_code=country_code,
                formatted=formatted,
            )
            self.db_session.add(address)
            await self.db_session.flush()
            assignment = await self.add_assignment(
                address_owner_id=owner.id,
                address_id=address.id,
                label=label,
                is_default=is_default or not existing_assignments,
                instructions=instructions,
            )
            await self.db_session.commit()
        except IntegrityError:
            await self.db_session.rollback()
            raise AddressConflictError from None

        created_assignment = await self.db_session.scalar(
            select(AddressAssignmentModel).where(
                AddressAssignmentModel.id == assignment.id
            )
        )
        if created_assignment is None:
            raise AddressAssignmentNotFoundError(assignment_id=assignment.id)
        return created_assignment

    async def update_customer_profile_address(
        self,
        *,
        customer_profile_id: int,
        assignment_id: int,
        label: AddressLabel,
        line1: str,
        line2: str | None,
        city: str,
        state: str,
        postal_code: str,
        country_code: str,
        formatted: str | None,
        instructions: str | None,
        is_default: bool,
    ) -> AddressAssignmentModel:
        assignment = await self.get_customer_profile_assignment(
            customer_profile_id=customer_profile_id,
            assignment_id=assignment_id,
        )
        if assignment is None:
            raise AddressAssignmentNotFoundError(assignment_id=assignment_id)

        if is_default:
            await self._clear_owner_default(
                address_owner_id=assignment.address_owner_id
            )

        try:
            assignment.label = label
            assignment.is_default = is_default
            assignment.instructions = instructions

            address = assignment.address
            address.line1 = line1
            address.line2 = line2
            address.city = city
            address.state = state
            address.postal_code = postal_code
            address.country_code = country_code
            address.formatted = formatted

            await self.db_session.commit()
        except IntegrityError:
            await self.db_session.rollback()
            raise AddressConflictError from None

        updated_assignment = await self.get_customer_profile_assignment(
            customer_profile_id=customer_profile_id,
            assignment_id=assignment_id,
        )
        if updated_assignment is None:
            raise AddressAssignmentNotFoundError(assignment_id=assignment_id)
        return updated_assignment

    async def set_default_assignment(
        self,
        *,
        assignment_id: int,
    ) -> None:
        assignment = await self.db_session.get(AddressAssignmentModel, assignment_id)
        if assignment is None:
            raise AddressAssignmentNotFoundError(assignment_id=assignment_id)

        await self._clear_owner_default(address_owner_id=assignment.address_owner_id)
        assignment.is_default = True
        await self.db_session.flush()

    async def remove_assignment(
        self,
        *,
        assignment_id: int,
    ) -> None:
        assignment = await self.db_session.get(AddressAssignmentModel, assignment_id)
        if assignment is None:
            raise AddressAssignmentNotFoundError(assignment_id=assignment_id)
        await self.db_session.delete(assignment)
        await self.db_session.flush()

    @staticmethod
    def build_location_from_lat_lng(
        *,
        lat: float | None,
        lng: float | None,
    ) -> WKBElement | WKTElement | None:
        if lat is None and lng is None:
            return None
        if lat is None or lng is None:
            raise AddressCoordinatePairError
        if lat < -90 or lat > 90:
            raise AddressCoordinateRangeError(field_name="lat", value=lat)
        if lng < -180 or lng > 180:
            raise AddressCoordinateRangeError(field_name="lng", value=lng)
        return WKTElement(f"POINT({lng} {lat})", srid=4326)

    async def _clear_owner_default(self, *, address_owner_id: int) -> None:
        await self.db_session.execute(
            update(AddressAssignmentModel)
            .where(AddressAssignmentModel.address_owner_id == address_owner_id)
            .values(is_default=False)
        )

    async def _require_owner(self, *, address_owner_id: int) -> AddressOwnerModel:
        owner = await self.db_session.get(AddressOwnerModel, address_owner_id)
        if owner is None:
            raise AddressOwnerNotFoundError(address_owner_id=address_owner_id)
        return owner
