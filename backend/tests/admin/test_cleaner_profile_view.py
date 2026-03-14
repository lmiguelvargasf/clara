from pathlib import Path
from types import SimpleNamespace
from typing import cast

import pytest
from starlette.requests import Request
from starlette_admin.contrib.sqla import ModelView

from backend.admin.views._cleaner_identity_fields import (
    _MAX_INLINE_IDENTITY_DOCUMENT_PREVIEW_BYTES,
    CleanerIdentityDocumentPreviewField,
)
from backend.admin.views.cleaner_profile import view
from backend.apps.users.models import CleanerBackgroundCheckStatus
from backend.config.base import settings

_UNEXPECTED_DELETE_PROFILE_LOOKUP = (
    "Cleaner profile lookup should not run for delete action"
)


def test_cleaner_profile_admin_view_exposes_automated_review_fields() -> None:
    fields_by_name = {field.name: field for field in view.fields}
    exclude_fields_from_create = view.exclude_fields_from_create
    exclude_fields_from_edit = view.exclude_fields_from_edit

    assert exclude_fields_from_create is not None
    assert exclude_fields_from_edit is not None
    assert "automated_identity_verification_at" in exclude_fields_from_create
    assert "automated_identity_verification_confidence" in exclude_fields_from_create
    assert "automated_identity_verification_summary" in exclude_fields_from_create
    assert (
        "automated_identity_verification_is_government_identity_document"
        in exclude_fields_from_create
    )
    assert (
        "automated_identity_verification_document_is_legible"
        in exclude_fields_from_create
    )
    assert (
        "automated_identity_verification_submitted_identity_number_matches"
        in exclude_fields_from_create
    )
    assert (
        "automated_identity_verification_detected_identity_document_number"
        in exclude_fields_from_create
    )
    assert (
        "automated_identity_verification_applicant_name_matches"
        in exclude_fields_from_create
    )
    assert "automated_identity_verification_reasons" in exclude_fields_from_create
    assert (
        "automated_identity_verification_detected_identity_document_number"
        in exclude_fields_from_edit
    )

    automated_review_at = fields_by_name["automated_identity_verification_at"]
    automated_review_confidence = fields_by_name[
        "automated_identity_verification_confidence"
    ]
    automated_review_summary = fields_by_name["automated_identity_verification_summary"]
    detected_number = fields_by_name[
        "automated_identity_verification_detected_identity_document_number"
    ]
    is_government_document = fields_by_name[
        "automated_identity_verification_is_government_identity_document"
    ]
    preview = fields_by_name["identity_document_preview"]
    raw_document_object = fields_by_name["identity_document_picture_url"]

    assert automated_review_at.exclude_from_detail is False
    assert automated_review_at.label == "Automated Review At"
    assert automated_review_confidence.exclude_from_detail is False
    assert automated_review_confidence.label == "Automated Review Confidence"
    assert automated_review_summary.exclude_from_detail is False
    assert automated_review_summary.label == "Automated Review Summary"
    assert detected_number.exclude_from_detail is False
    assert detected_number.label == "Detected ID Number"
    assert is_government_document.exclude_from_detail is False
    assert is_government_document.label == "Government ID Detected"
    assert preview.exclude_from_detail is False
    assert preview.display_template == "displays/cleaner_identity_document_preview.html"
    assert raw_document_object.exclude_from_detail is True


def test_cleaner_profile_admin_view_orders_identity_review_fields_for_detail() -> None:
    detail_fields_order = view.detail_fields_order

    assert detail_fields_order.index("id") < detail_fields_order.index(
        "identity_document_number"
    )
    assert detail_fields_order.index("identity_document_number") < (
        detail_fields_order.index(
            "automated_identity_verification_detected_identity_document_number"
        )
    )
    assert detail_fields_order.index(
        "automated_identity_verification_detected_identity_document_number"
    ) < detail_fields_order.index("identity_document_preview")


def test_cleaner_profile_admin_view_delete_actions_warn_about_user_deletion() -> None:
    delete_row_action = view._row_actions["delete"]
    delete_action = view._actions["delete"]

    assert (
        delete_row_action["confirmation"]
        == "Delete this cleaner account? This permanently deletes both the cleaner "
        "profile and the associated user."
    )
    assert delete_row_action["submit_btn_text"] == "Delete user and profile"
    assert delete_row_action["action_btn_class"] == "btn-danger"
    assert (
        delete_action["confirmation"]
        == "Delete the selected cleaner accounts? This permanently deletes each "
        "cleaner profile and its associated user."
    )
    assert delete_action["submit_btn_text"] == "Delete user and profile"


def test_cleaner_profile_admin_view_exposes_remove_stripe_account_row_action() -> None:
    remove_row_action = view._row_actions["remove_stripe_connect_account"]

    assert remove_row_action["text"] == "Remove Stripe Account"
    assert (
        remove_row_action["confirmation"]
        == "Remove this cleaner's Stripe connected account? This deletes the "
        "connected account in Stripe and clears the payout fields in Clara."
    )
    assert remove_row_action["submit_btn_text"] == "Remove Stripe account"
    assert remove_row_action["action_btn_class"] == "btn-danger"
    assert remove_row_action["exclude_from_list"] is True


@pytest.mark.asyncio
async def test_cleaner_profile_admin_view_skips_profile_lookup_for_unrelated_actions(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    request = Request(
        {
            "type": "http",
            "method": "GET",
            "path": "/",
            "headers": [],
            "query_string": b"",
        }
    )

    async def allow_action(
        self: ModelView,
        request: Request,
        name: str,  # pragma: no cover - signature shim
    ) -> bool:
        return True

    async def fail_if_called(request: Request) -> None:
        raise AssertionError(_UNEXPECTED_DELETE_PROFILE_LOOKUP)

    monkeypatch.setattr(ModelView, "is_row_action_allowed", allow_action)
    monkeypatch.setattr(view, "_get_cleaner_profile_for_request", fail_if_called)

    allowed = await view.is_row_action_allowed(request, "delete")

    assert allowed is True


@pytest.mark.asyncio
async def test_cleaner_profile_admin_view_checks_profile_for_relevant_actions(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    request = Request(
        {
            "type": "http",
            "method": "GET",
            "path": "/",
            "headers": [],
            "query_string": b"",
        }
    )
    lookup_calls = 0

    async def allow_action(
        self: ModelView,
        request: Request,
        name: str,  # pragma: no cover - signature shim
    ) -> bool:
        return True

    async def lookup_profile(request: Request) -> SimpleNamespace:
        nonlocal lookup_calls
        lookup_calls += 1
        return SimpleNamespace(
            background_check_status=CleanerBackgroundCheckStatus.PENDING,
            stripe_account_id="acct_123",
        )

    monkeypatch.setattr(ModelView, "is_row_action_allowed", allow_action)
    monkeypatch.setattr(view, "_get_cleaner_profile_for_request", lookup_profile)

    confirm_allowed = await view.is_row_action_allowed(request, "confirm_identity")
    remove_allowed = await view.is_row_action_allowed(
        request, "remove_stripe_connect_account"
    )

    assert confirm_allowed is True
    assert remove_allowed is True
    assert lookup_calls == 2


@pytest.mark.asyncio
async def test_cleaner_identity_document_preview_hides_large_inline_documents(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, "cleaner_onboarding_local_upload_dir", str(tmp_path))
    identity_document_path = (
        tmp_path / "cleaner-onboarding" / "identity-document" / "2026" / "03" / "12"
    )
    identity_document_path.mkdir(parents=True)
    identity_document_path = identity_document_path / "identity.png"
    identity_document_path.write_bytes(
        b"0" * (_MAX_INLINE_IDENTITY_DOCUMENT_PREVIEW_BYTES + 1)
    )
    field = CleanerIdentityDocumentPreviewField(name="identity_document_preview")
    request = Request({"type": "http", "method": "GET", "headers": []})

    data = await field.parse_obj(
        request,
        SimpleNamespace(identity_document_picture_url=identity_document_path.as_uri()),
    )

    assert data is not None
    data = cast(dict[str, object], data)
    assert data["preview_url"] is None
    error = data["error"]
    assert isinstance(error, str)
    assert "too large to embed" in error
