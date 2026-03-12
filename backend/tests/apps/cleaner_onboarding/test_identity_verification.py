from types import SimpleNamespace

import pytest
from litestar.datastructures.upload_file import UploadFile

from backend.apps.cleaner_onboarding.schemas import CleanerOnboardingSubmission
from backend.apps.cleaner_onboarding.services import (
    CleanerIdentityVerificationConfigurationError,
    CleanerIdentityVerificationResponseError,
    CleanerIdentityVerificationService,
    GeminiCleanerIdentityVerificationModel,
)
from backend.apps.users.models import CleanerBackgroundCheckStatus


def _build_submission(
    *,
    first_name: str = "Casey",
    last_name: str = "Cleaner",
    identity_document_number: str = "ID-777",
) -> CleanerOnboardingSubmission:
    return CleanerOnboardingSubmission(
        first_name=first_name,
        last_name=last_name,
        email="casey.cleaner@example.com",
        phone_number="+15555550188",
        password="SecurePassword123!",
        password_confirmation="SecurePassword123!",
        identity_document_number=identity_document_number,
        background_check_consent=True,
        identity_document_picture=UploadFile(
            content_type="image/png",
            filename="identity.png",
            file_data=b"identity-image",
        ),
        profile_picture=None,
        bio="Reliable and detail-oriented.",
    )


def _assert_verification_metadata(
    result,
    *,
    is_government_identity_document: bool,
    document_is_legible: bool,
    submitted_identity_number_matches: bool,
    detected_identity_document_number: str | None,
    applicant_name_matches: bool | None,
    reasons: str | None,
) -> None:
    assert (
        result.automated_identity_verification_is_government_identity_document
        is is_government_identity_document
    )
    assert (
        result.automated_identity_verification_document_is_legible
        is document_is_legible
    )
    assert (
        result.automated_identity_verification_submitted_identity_number_matches
        is submitted_identity_number_matches
    )
    assert (
        result.automated_identity_verification_detected_identity_document_number
        == detected_identity_document_number
    )
    assert (
        result.automated_identity_verification_applicant_name_matches
        is applicant_name_matches
    )
    assert result.automated_identity_verification_reasons == reasons


@pytest.mark.asyncio
async def test_verify_submission_auto_verifies_high_confidence_match(mocker) -> None:
    generate_content_mock = mocker.AsyncMock(
        return_value=SimpleNamespace(
            parsed={
                "is_government_identity_document": True,
                "document_is_legible": True,
                "submitted_identity_number_matches": True,
                "detected_identity_document_number": "ID-777",
                "applicant_name_matches": True,
                "confidence": 0.98,
                "summary": "Document number and name matched the uploaded ID.",
                "reasons": ["number matched", "name matched"],
            }
        )
    )
    mocker.patch(
        "google.genai.Client",
        return_value=SimpleNamespace(
            aio=SimpleNamespace(
                models=SimpleNamespace(generate_content=generate_content_mock)
            ),
        ),
    )
    service = CleanerIdentityVerificationService(api_key="test-api-key")

    result = await service.verify_submission(_build_submission())
    call_kwargs = generate_content_mock.await_args.kwargs

    assert result.background_check_status is CleanerBackgroundCheckStatus.VERIFIED
    assert result.automated_identity_verification_confidence == 0.98
    assert result.automated_identity_verification_summary == (
        "Document number and name matched the uploaded ID."
    )
    assert result.automated_identity_verification_at is not None
    assert call_kwargs["model"] == "gemini-3.1-flash-lite-preview"
    assert (
        call_kwargs["config"].response_schema is GeminiCleanerIdentityVerificationModel
    )
    thinking_level = call_kwargs["config"].thinking_config.thinking_level
    assert getattr(thinking_level, "value", thinking_level) == "MINIMAL"
    _assert_verification_metadata(
        result,
        is_government_identity_document=True,
        document_is_legible=True,
        submitted_identity_number_matches=True,
        detected_identity_document_number="ID-777",
        applicant_name_matches=True,
        reasons="number matched\nname matched",
    )


@pytest.mark.asyncio
async def test_verify_submission_keeps_pending_for_low_confidence_response(
    mocker,
) -> None:
    generate_content_mock = mocker.AsyncMock(
        return_value=SimpleNamespace(
            text=(
                "```json\n"
                "{\n"
                '  "isGovernmentIdentityDocument": true,\n'
                '  "documentIsLegible": true,\n'
                '  "submittedIdentityNumberMatches": true,\n'
                '  "detectedIdentityDocumentNumber": "ID-777",\n'
                '  "applicantNameMatches": null,\n'
                '  "confidence": 0.41,\n'
                '  "summary": "Number appears to match, but the image is too '
                'blurry to auto-approve."\n'
                "}\n"
                "```"
            )
        )
    )
    mocker.patch(
        "google.genai.Client",
        return_value=SimpleNamespace(
            aio=SimpleNamespace(
                models=SimpleNamespace(generate_content=generate_content_mock)
            ),
        ),
    )
    service = CleanerIdentityVerificationService(api_key="test-api-key")

    result = await service.verify_submission(_build_submission())

    assert result.background_check_status is CleanerBackgroundCheckStatus.PENDING
    assert result.automated_identity_verification_confidence == 0.41
    assert result.automated_identity_verification_summary == (
        "Number appears to match, but the image is too blurry to auto-approve."
    )
    assert result.automated_identity_verification_at is not None
    _assert_verification_metadata(
        result,
        is_government_identity_document=True,
        document_is_legible=True,
        submitted_identity_number_matches=True,
        detected_identity_document_number="ID-777",
        applicant_name_matches=None,
        reasons=None,
    )


@pytest.mark.asyncio
async def test_verify_submission_keeps_pending_when_detected_number_mismatches(
    mocker,
) -> None:
    generate_content_mock = mocker.AsyncMock(
        return_value=SimpleNamespace(
            parsed={
                "is_government_identity_document": True,
                "document_is_legible": True,
                "submitted_identity_number_matches": True,
                "detected_identity_document_number": "ID-999",
                "applicant_name_matches": True,
                "confidence": 0.99,
                "summary": "Detected number does not match the submitted ID.",
            }
        )
    )
    mocker.patch(
        "google.genai.Client",
        return_value=SimpleNamespace(
            aio=SimpleNamespace(
                models=SimpleNamespace(generate_content=generate_content_mock)
            ),
        ),
    )
    service = CleanerIdentityVerificationService(api_key="test-api-key")

    result = await service.verify_submission(_build_submission())

    assert result.background_check_status is CleanerBackgroundCheckStatus.PENDING
    assert result.automated_identity_verification_confidence == 0.99
    assert result.automated_identity_verification_summary == (
        "Detected number does not match the submitted ID."
    )
    assert result.automated_identity_verification_at is not None
    _assert_verification_metadata(
        result,
        is_government_identity_document=True,
        document_is_legible=True,
        submitted_identity_number_matches=True,
        detected_identity_document_number="ID-999",
        applicant_name_matches=True,
        reasons=None,
    )


@pytest.mark.asyncio
async def test_verify_submission_accepts_wrapped_json_payload(mocker) -> None:
    generate_content_mock = mocker.AsyncMock(
        return_value=SimpleNamespace(
            parsed={
                "identity_verification": {
                    "is_government_identity_document": True,
                    "document_is_legible": True,
                    "submitted_identity_number_matches": True,
                    "detected_identity_document_number": "ID-777",
                    "applicant_name_matches": True,
                    "confidence": 0.97,
                    "summary": "Wrapped payload still matched successfully.",
                    "reasons": ["wrapped payload"],
                }
            }
        )
    )
    mocker.patch(
        "google.genai.Client",
        return_value=SimpleNamespace(
            aio=SimpleNamespace(
                models=SimpleNamespace(generate_content=generate_content_mock)
            ),
        ),
    )
    service = CleanerIdentityVerificationService(api_key="test-api-key")

    result = await service.verify_submission(_build_submission())

    assert result.background_check_status is CleanerBackgroundCheckStatus.VERIFIED
    assert result.automated_identity_verification_summary == (
        "Wrapped payload still matched successfully."
    )
    _assert_verification_metadata(
        result,
        is_government_identity_document=True,
        document_is_legible=True,
        submitted_identity_number_matches=True,
        detected_identity_document_number="ID-777",
        applicant_name_matches=True,
        reasons="wrapped payload",
    )


@pytest.mark.asyncio
async def test_verify_submission_invalid_response_includes_diagnostics(mocker) -> None:
    generate_content_mock = mocker.AsyncMock(
        return_value=SimpleNamespace(
            text="not valid json",
            response_id="resp-123",
            model_version="gemini-2.5-flash",
            prompt_feedback={"block_reason": "NONE"},
            candidates=[
                SimpleNamespace(
                    finish_reason="STOP",
                    token_count=87,
                )
            ],
        )
    )
    mocker.patch(
        "google.genai.Client",
        return_value=SimpleNamespace(
            aio=SimpleNamespace(
                models=SimpleNamespace(generate_content=generate_content_mock)
            ),
        ),
    )
    service = CleanerIdentityVerificationService(api_key="test-api-key")

    with pytest.raises(CleanerIdentityVerificationResponseError) as exc_info:
        await service.verify_submission(_build_submission())

    error = exc_info.value
    assert error.detail == (
        "Unable to coerce Gemini output into the expected JSON object."
    )
    assert error.debug_context["Response ID"] == "resp-123"
    assert error.debug_context["Model version"] == "gemini-2.5-flash"
    assert error.debug_context["Finish reason"] == "STOP"
    assert error.debug_context["Candidate token count"] == "87"
    assert "not valid json" in error.debug_context["Raw response text"]
    assert "block_reason" in error.debug_context["Prompt feedback"]


@pytest.mark.asyncio
async def test_verify_submission_retries_after_max_tokens_invalid_response(
    mocker,
) -> None:
    generate_content_mock = mocker.AsyncMock(
        side_effect=[
            SimpleNamespace(
                text='{"summary": "incomplete"',
                response_id="resp-retry-1",
                model_version="gemini-3.1-flash-lite-preview",
                candidates=[
                    SimpleNamespace(
                        finish_reason="MAX_TOKENS",
                        token_count=1024,
                    )
                ],
            ),
            SimpleNamespace(
                parsed={
                    "is_government_identity_document": True,
                    "document_is_legible": True,
                    "submitted_identity_number_matches": True,
                    "detected_identity_document_number": "ID-777",
                    "applicant_name_matches": True,
                    "confidence": 0.96,
                    "summary": "Retry returned valid JSON.",
                    "reasons": ["retry succeeded"],
                }
            ),
        ]
    )
    mocker.patch(
        "google.genai.Client",
        return_value=SimpleNamespace(
            aio=SimpleNamespace(
                models=SimpleNamespace(generate_content=generate_content_mock)
            ),
        ),
    )
    service = CleanerIdentityVerificationService(api_key="test-api-key")

    result = await service.verify_submission(_build_submission())

    assert generate_content_mock.await_count == 2
    first_call = generate_content_mock.await_args_list[0].kwargs
    second_call = generate_content_mock.await_args_list[1].kwargs
    assert first_call["config"].max_output_tokens == 1024
    assert second_call["config"].max_output_tokens == 2048
    assert result.background_check_status is CleanerBackgroundCheckStatus.VERIFIED
    assert result.automated_identity_verification_summary == (
        "Retry returned valid JSON."
    )
    _assert_verification_metadata(
        result,
        is_government_identity_document=True,
        document_is_legible=True,
        submitted_identity_number_matches=True,
        detected_identity_document_number="ID-777",
        applicant_name_matches=True,
        reasons="retry succeeded",
    )


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("parsed_response", "expected_summary"),
    [
        (
            {
                "is_government_identity_document": True,
                "document_is_legible": True,
                "submitted_identity_number_matches": True,
                "detected_identity_document_number": "ID-777",
                "applicant_name_matches": False,
                "confidence": 0.99,
                "summary": "Applicant name conflicts with the uploaded ID.",
            },
            "Applicant name conflicts with the uploaded ID.",
        ),
        (
            {
                "is_government_identity_document": True,
                "document_is_legible": False,
                "submitted_identity_number_matches": True,
                "detected_identity_document_number": "ID-777",
                "applicant_name_matches": True,
                "confidence": 0.99,
                "summary": "Document is too blurry to verify safely.",
            },
            "Document is too blurry to verify safely.",
        ),
        (
            {
                "is_government_identity_document": False,
                "document_is_legible": True,
                "submitted_identity_number_matches": True,
                "detected_identity_document_number": "ID-777",
                "applicant_name_matches": True,
                "confidence": 0.99,
                "summary": "Uploaded image does not appear to be a government ID.",
            },
            "Uploaded image does not appear to be a government ID.",
        ),
    ],
)
async def test_verify_submission_keeps_pending_for_other_failed_safety_checks(
    mocker,
    parsed_response: dict[str, object],
    expected_summary: str,
) -> None:
    generate_content_mock = mocker.AsyncMock(
        return_value=SimpleNamespace(parsed=parsed_response)
    )
    mocker.patch(
        "google.genai.Client",
        return_value=SimpleNamespace(
            aio=SimpleNamespace(
                models=SimpleNamespace(generate_content=generate_content_mock)
            ),
        ),
    )
    service = CleanerIdentityVerificationService(api_key="test-api-key")

    result = await service.verify_submission(_build_submission())

    assert result.background_check_status is CleanerBackgroundCheckStatus.PENDING
    assert result.automated_identity_verification_confidence == 0.99
    assert result.automated_identity_verification_summary == expected_summary
    assert result.automated_identity_verification_at is not None
    is_government_identity_document = parsed_response["is_government_identity_document"]
    document_is_legible = parsed_response["document_is_legible"]
    submitted_identity_number_matches = parsed_response[
        "submitted_identity_number_matches"
    ]
    detected_identity_document_number = parsed_response[
        "detected_identity_document_number"
    ]
    applicant_name_matches = parsed_response["applicant_name_matches"]

    assert isinstance(is_government_identity_document, bool)
    assert isinstance(document_is_legible, bool)
    assert isinstance(submitted_identity_number_matches, bool)
    assert detected_identity_document_number is None or isinstance(
        detected_identity_document_number, str
    )
    assert applicant_name_matches is None or isinstance(applicant_name_matches, bool)
    _assert_verification_metadata(
        result,
        is_government_identity_document=is_government_identity_document,
        document_is_legible=document_is_legible,
        submitted_identity_number_matches=submitted_identity_number_matches,
        detected_identity_document_number=detected_identity_document_number,
        applicant_name_matches=applicant_name_matches,
        reasons=None,
    )


@pytest.mark.asyncio
async def test_verify_submission_requires_gemini_api_key() -> None:
    service = CleanerIdentityVerificationService(api_key="")

    with pytest.raises(CleanerIdentityVerificationConfigurationError):
        await service.verify_submission(_build_submission())
