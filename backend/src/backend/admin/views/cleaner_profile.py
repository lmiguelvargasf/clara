from collections.abc import Sequence
from html import escape
from urllib.parse import urlencode

from asyncpg.exceptions import ForeignKeyViolationError
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.requests import Request
from starlette_admin import action
from starlette_admin._types import RequestAction
from starlette_admin.actions import row_action
from starlette_admin.contrib.sqla import ModelView
from starlette_admin.contrib.sqla.converters import BaseSQLAModelConverter
from starlette_admin.exceptions import ActionFailed, FormValidationError
from starlette_admin.fields import BaseField

from backend.apps.bookings.models import BookingModel
from backend.apps.payments.services import PaymentError, PaymentService
from backend.apps.users.models import (
    CleanerBackgroundCheckStatus,
    CleanerProfileModel,
    UserType,
)

from ._cleaner_identity_fields import insert_cleaner_identity_display_fields
from ._field_ordering import order_fields
from ._user_display_fields import insert_user_display_fields

_CLEANER_PROFILE_NOT_FOUND = "Cleaner profile not found."
_ONLY_PENDING_CLEANERS_CAN_BE_CONFIRMED = (
    "Only pending cleaner profiles can be confirmed."
)
_ADMIN_SESSION_UNAVAILABLE = "Admin session is unavailable."
_CLEANER_PROFILE_USER_REQUIRED = "Cleaner profile is missing its associated user."
_DELETE_CLEANER_CONFIRMATION = (
    "Delete this cleaner account? This permanently deletes both the cleaner "
    "profile and the associated user."
)
_DELETE_SELECTED_CLEANERS_CONFIRMATION = (
    "Delete the selected cleaner accounts? This permanently deletes each "
    "cleaner profile and its associated user."
)
_DELETE_CLEANER_SUBMIT_TEXT = "Delete user and profile"
_DELETE_CLEANER_SUCCESS = "Cleaner account and profile were successfully deleted."
_REMOVE_STRIPE_ACCOUNT_CONFIRMATION = (
    "Remove this cleaner's Stripe connected account? This deletes the connected "
    "account in Stripe and clears the payout fields in Clara."
)
_REMOVE_STRIPE_ACCOUNT_SUBMIT_TEXT = "Remove Stripe account"
_REMOVE_STRIPE_ACCOUNT_SUCCESS = "Stripe connected account was successfully removed."
_CLEANER_STRIPE_ACCOUNT_REQUIRED = "Cleaner profile does not have a Stripe account."
_BOOKING_ADMIN_IDENTITY = "booking"
_DELETE_CLEANER_RELATED_RECORDS_MESSAGE = (
    "This cleaner can't be deleted yet because it is still linked to other "
    "records. Delete those related records first, then try again."
)


def _format_cleaner_booking_delete_blocked_message(
    *,
    blocked_profiles: int,
    booking_count: int,
    booking_list_links: Sequence[str],
) -> str:
    booking_label = "booking" if booking_count == 1 else "bookings"
    linked_lists = ", ".join(booking_list_links)
    if blocked_profiles == 1:
        return (
            "This cleaner can't be deleted yet because they are attached to "
            f"{booking_count} existing {booking_label}. {linked_lists}, delete "
            f"{'that booking' if booking_count == 1 else 'those bookings'}, then try "
            "again."
        )

    cleaner_label = "cleaner" if blocked_profiles == 1 else "cleaners"
    return (
        "These cleaners can't be deleted yet because "
        f"{blocked_profiles} selected {cleaner_label} are attached to "
        f"{booking_count} existing {booking_label}. Open the filtered booking "
        f"lists: {linked_lists}. Delete those bookings first, then try again."
    )


class CleanerProfileAdminView(ModelView):
    label = "Cleaner Profiles"
    name = "Cleaner Profile"
    identity = "cleaner-profile"

    exclude_fields_from_create = (
        "automated_identity_verification_at",
        "automated_identity_verification_confidence",
        "automated_identity_verification_summary",
        "automated_identity_verification_is_government_identity_document",
        "automated_identity_verification_document_is_legible",
        "automated_identity_verification_submitted_identity_number_matches",
        "automated_identity_verification_detected_identity_document_number",
        "automated_identity_verification_applicant_name_matches",
        "automated_identity_verification_reasons",
        "created_at",
        "updated_at",
    )
    exclude_fields_from_edit = (
        "automated_identity_verification_at",
        "automated_identity_verification_confidence",
        "automated_identity_verification_summary",
        "automated_identity_verification_is_government_identity_document",
        "automated_identity_verification_document_is_legible",
        "automated_identity_verification_submitted_identity_number_matches",
        "automated_identity_verification_detected_identity_document_number",
        "automated_identity_verification_applicant_name_matches",
        "automated_identity_verification_reasons",
        "created_at",
        "updated_at",
    )

    searchable_fields = ("phone_number", "identity_document_number", "bio")
    sortable_fields = (
        "id",
        "background_check_status",
        "average_rating",
        "created_at",
        "updated_at",
    )
    list_fields_order = (
        "id",
        "user_first_name",
        "user_last_name",
        "user_email",
        "phone_number",
        "background_check_status",
        "identity_document_number",
        "average_rating",
        "user_last_login_at",
        "created_at",
        "updated_at",
    )
    detail_fields_order = (
        "id",
        "identity_document_number",
        "automated_identity_verification_detected_identity_document_number",
        "identity_document_preview",
        "user_first_name",
        "user_last_name",
        "user_email",
        "phone_number",
        "profile_picture_url",
        "average_rating",
        "background_check_consent",
        "background_check_status",
        "automated_identity_verification_is_government_identity_document",
        "automated_identity_verification_document_is_legible",
        "automated_identity_verification_submitted_identity_number_matches",
        "automated_identity_verification_applicant_name_matches",
        "automated_identity_verification_at",
        "automated_identity_verification_confidence",
        "automated_identity_verification_summary",
        "automated_identity_verification_reasons",
        "bio",
        "user_last_login_at",
        "created_at",
        "updated_at",
    )

    def __init__(
        self,
        model: type[CleanerProfileModel],
        icon: str | None = None,
        name: str | None = None,
        label: str | None = None,
        identity: str | None = None,
        converter: BaseSQLAModelConverter | None = None,
    ) -> None:
        super().__init__(model, icon, name, label, identity, converter)
        self.fields = insert_user_display_fields(list(self.fields))
        self.fields = insert_cleaner_identity_display_fields(list(self.fields))
        self._configure_list_fields()
        self._configure_detail_fields()

    def _configure_list_fields(self) -> None:
        desired = set(self.list_fields_order)
        fields_by_name = {field.name: field for field in self.fields}
        ordered_fields = [
            fields_by_name[name]
            for name in self.list_fields_order
            if name in fields_by_name
        ]
        remaining_fields = [field for field in self.fields if field.name not in desired]
        self.fields = [*ordered_fields, *remaining_fields]

        for field in self.fields:
            field.exclude_from_list = field.name not in desired
            if field.name == "user_last_login_at":
                field.label = "Last Login"
            if field.name == "background_check_status":
                field.label = "Application Status"

    def _configure_detail_fields(self) -> None:
        desired = set(self.detail_fields_order)
        for field in self.fields:
            field.exclude_from_detail = field.name not in desired
            if field.name == "id":
                field.label = "Cleaner ID"
            if field.name == "user_last_login_at":
                field.label = "Last Login"
            if field.name == "background_check_status":
                field.label = "Application Status"
            if field.name == "identity_document_number":
                field.label = "Submitted ID Number"
            if (
                field.name
                == "automated_identity_verification_detected_identity_document_number"
            ):
                field.label = "Detected ID Number"
            if field.name == "automated_identity_verification_at":
                field.label = "Automated Review At"
            if field.name == "automated_identity_verification_confidence":
                field.label = "Automated Review Confidence"
            if field.name == "automated_identity_verification_summary":
                field.label = "Automated Review Summary"
            if (
                field.name
                == "automated_identity_verification_is_government_identity_document"
            ):
                field.label = "Government ID Detected"
            if field.name == "automated_identity_verification_document_is_legible":
                field.label = "Document Legible"
            if (
                field.name
                == "automated_identity_verification_submitted_identity_number_matches"
            ):
                field.label = "Submitted Number Matches"
            if field.name == "automated_identity_verification_applicant_name_matches":
                field.label = "Applicant Name Matches"
            if field.name == "automated_identity_verification_reasons":
                field.label = "Automated Review Reasons"
            if field.name == "identity_document_picture_url":
                field.label = "Identity Document Object"
            if field.name == "identity_document_preview":
                field.label = "Identity Document"
            if field.name == "profile_picture_url":
                field.label = "Profile Picture Object"

    def get_fields_list(
        self,
        request: Request,
        action: RequestAction = RequestAction.LIST,
    ) -> Sequence[BaseField]:
        fields = list(super().get_fields_list(request, action))
        if action is RequestAction.DETAIL:
            return order_fields(fields, self.detail_fields_order)
        return fields

    async def is_row_action_allowed(self, request: Request, name: str) -> bool:
        if not await super().is_row_action_allowed(request, name):
            return False
        if name not in {"confirm_identity", "remove_stripe_connect_account"}:
            return True

        cleaner_profile = await self._get_cleaner_profile_for_request(request)
        if name == "confirm_identity":
            return (
                cleaner_profile is not None
                and cleaner_profile.background_check_status
                is CleanerBackgroundCheckStatus.PENDING
            )
        return (
            cleaner_profile is not None
            and cleaner_profile.stripe_account_id is not None
        )

    async def _remove_cleaner_stripe_account(
        self,
        request: Request,
        cleaner_profile: CleanerProfileModel,
    ) -> str:
        stripe_account_id = cleaner_profile.stripe_account_id
        if stripe_account_id is None:
            raise ActionFailed(_CLEANER_STRIPE_ACCOUNT_REQUIRED)

        session = request.state.session
        if not isinstance(session, AsyncSession):
            raise ActionFailed(_ADMIN_SESSION_UNAVAILABLE)

        try:
            await PaymentService(session).remove_connected_account_by_id(
                stripe_account_id=stripe_account_id
            )
        except PaymentError as exc:
            raise ActionFailed(str(exc)) from exc

        return _REMOVE_STRIPE_ACCOUNT_SUCCESS

    async def before_create(
        self, request: Request, data: dict[str, object], obj: CleanerProfileModel
    ) -> None:
        self._validate_user(obj)
        await super().before_create(request, data, obj)

    async def before_edit(
        self, request: Request, data: dict[str, object], obj: CleanerProfileModel
    ) -> None:
        self._validate_user(obj)
        await super().before_edit(request, data, obj)

    async def delete(self, request: Request, pks: list[object]) -> int:
        session = request.state.session
        if not isinstance(session, AsyncSession):
            raise ActionFailed(_ADMIN_SESSION_UNAVAILABLE)

        cleaner_profiles = await self.find_by_pks(request, pks)
        blocked_booking_counts: dict[int, int] = {}
        for cleaner_profile in cleaner_profiles:
            booking_ids = await self._list_booking_ids(
                session=session,
                cleaner_profile_id=cleaner_profile.id,
            )
            if not booking_ids:
                continue
            blocked_booking_counts[cleaner_profile.id] = len(booking_ids)

        if blocked_booking_counts:
            raise ActionFailed(
                _format_cleaner_booking_delete_blocked_message(
                    blocked_profiles=len(blocked_booking_counts),
                    booking_count=sum(blocked_booking_counts.values()),
                    booking_list_links=self._build_booking_list_links(
                        request=request,
                        cleaner_profile_ids=tuple(blocked_booking_counts.keys()),
                    ),
                )
            )

        for cleaner_profile in cleaner_profiles:
            await self.before_delete(request, cleaner_profile)
            user = cleaner_profile.user
            if user is None:
                raise ActionFailed(_CLEANER_PROFILE_USER_REQUIRED)
            await session.delete(user)

        try:
            await session.commit()
        except IntegrityError as exc:
            await session.rollback()
            if self._is_related_record_violation(exc):
                raise ActionFailed(_DELETE_CLEANER_RELATED_RECORDS_MESSAGE) from None
            raise

        for cleaner_profile in cleaner_profiles:
            await self.after_delete(request, cleaner_profile)
        return len(cleaner_profiles)

    @staticmethod
    async def _list_booking_ids(
        *,
        session: AsyncSession,
        cleaner_profile_id: int,
    ) -> list[int]:
        rows = await session.scalars(
            select(BookingModel.id)
            .where(BookingModel.cleaner_profile_id == cleaner_profile_id)
            .order_by(BookingModel.id.asc())
        )
        return list(rows)

    @staticmethod
    def _build_booking_list_links(
        *,
        request: Request,
        cleaner_profile_ids: Sequence[int],
    ) -> list[str]:
        list_route = f"{request.app.state.ROUTE_NAME}:list"
        links: list[str] = []
        for cleaner_profile_id in cleaner_profile_ids:
            list_url = request.url_for(
                list_route,
                identity=_BOOKING_ADMIN_IDENTITY,
            )
            query = urlencode({"cleaner_profile_id": cleaner_profile_id})
            links.append(
                f'<a href="{escape(f"{list_url}?{query}")}" class="alert-link">'
                f"View cleaner #{cleaner_profile_id} bookings in admin</a>"
            )
        return links

    @staticmethod
    def _is_related_record_violation(exc: IntegrityError) -> bool:
        return getattr(exc.orig, "sqlstate", None) == ForeignKeyViolationError.sqlstate

    async def _get_cleaner_profile_for_request(
        self, request: Request
    ) -> CleanerProfileModel | None:
        pk = request.path_params.get("pk") or request.query_params.get("pk")
        if pk is None:
            return None
        cleaner_profile = await self.find_by_pk(request, pk)
        if cleaner_profile is None or not isinstance(
            cleaner_profile, CleanerProfileModel
        ):
            return None
        return cleaner_profile

    @row_action(
        name="confirm_identity",
        text="Confirm Identity",
        confirmation="Mark this cleaner identity check as verified?",
        action_btn_class="btn-success",
        submit_btn_class="btn-success",
        submit_btn_text="Confirm",
        icon_class="fa fa-check",
        exclude_from_list=True,
    )
    async def confirm_identity(self, request: Request, pk: object) -> str:
        cleaner_profile = await self.find_by_pk(request, pk)
        if cleaner_profile is None:
            raise ActionFailed(_CLEANER_PROFILE_NOT_FOUND)
        if (
            cleaner_profile.background_check_status
            is not CleanerBackgroundCheckStatus.PENDING
        ):
            raise ActionFailed(_ONLY_PENDING_CLEANERS_CAN_BE_CONFIRMED)

        session = request.state.session
        if not isinstance(session, AsyncSession):
            raise ActionFailed(_ADMIN_SESSION_UNAVAILABLE)

        cleaner_profile.background_check_status = CleanerBackgroundCheckStatus.VERIFIED
        session.add(cleaner_profile)
        await session.commit()
        return "Cleaner identity confirmed."

    @row_action(
        name="remove_stripe_connect_account",
        text="Remove Stripe Account",
        confirmation=_REMOVE_STRIPE_ACCOUNT_CONFIRMATION,
        action_btn_class="btn-danger",
        submit_btn_class="btn-danger",
        submit_btn_text=_REMOVE_STRIPE_ACCOUNT_SUBMIT_TEXT,
        icon_class="fa fa-unlink",
        exclude_from_list=True,
    )
    async def remove_stripe_connect_account(self, request: Request, pk: object) -> str:
        cleaner_profile = await self.find_by_pk(request, pk)
        if cleaner_profile is None:
            raise ActionFailed(_CLEANER_PROFILE_NOT_FOUND)
        return await self._remove_cleaner_stripe_account(request, cleaner_profile)

    @action(
        name="delete",
        text="Delete",
        confirmation=_DELETE_SELECTED_CLEANERS_CONFIRMATION,
        submit_btn_text=_DELETE_CLEANER_SUBMIT_TEXT,
        submit_btn_class="btn-danger",
        icon_class="fa-solid fa-trash",
    )
    async def delete_action(self, request: Request, pks: list[object]) -> str:
        affected_rows = await self.delete(request, pks)
        if affected_rows == 1:
            return _DELETE_CLEANER_SUCCESS
        return (
            f"{affected_rows} cleaner accounts and profiles were successfully deleted."
        )

    @row_action(
        name="delete",
        text="Delete",
        confirmation=_DELETE_CLEANER_CONFIRMATION,
        icon_class="fa-solid fa-trash",
        submit_btn_text=_DELETE_CLEANER_SUBMIT_TEXT,
        submit_btn_class="btn-danger",
        action_btn_class="btn-danger",
    )
    async def row_action_3_delete(self, request: Request, pk: object) -> str:
        await self.delete(request, [pk])
        return _DELETE_CLEANER_SUCCESS

    @staticmethod
    def _validate_user(obj: CleanerProfileModel) -> None:
        user = obj.user
        if user is None:
            raise FormValidationError({"user": "A user is required."})
        if user.user_type is not UserType.CLEANER or user.is_admin:
            raise FormValidationError(
                {
                    "user": (
                        "Cleaner profiles can only be assigned to non-admin users "
                        "with user type 'cleaner'."
                    )
                }
            )


view = CleanerProfileAdminView(CleanerProfileModel, icon="fa fa-id-badge")
