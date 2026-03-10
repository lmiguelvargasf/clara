from backend.admin.views.cleaner_profile import view


def test_cleaner_profile_admin_view_exposes_automated_review_fields() -> None:
    fields_by_name = {field.name: field for field in view.fields}
    exclude_fields_from_create = view.exclude_fields_from_create

    assert exclude_fields_from_create is not None
    assert "automated_identity_verification_at" in exclude_fields_from_create
    assert "automated_identity_verification_confidence" in exclude_fields_from_create
    assert "automated_identity_verification_summary" in exclude_fields_from_create

    automated_review_at = fields_by_name["automated_identity_verification_at"]
    automated_review_confidence = fields_by_name[
        "automated_identity_verification_confidence"
    ]
    automated_review_summary = fields_by_name["automated_identity_verification_summary"]

    assert automated_review_at.exclude_from_detail is False
    assert automated_review_at.label == "Automated Review At"
    assert automated_review_confidence.exclude_from_detail is False
    assert automated_review_confidence.label == "Automated Review Confidence"
    assert automated_review_summary.exclude_from_detail is False
    assert automated_review_summary.label == "Automated Review Summary"
