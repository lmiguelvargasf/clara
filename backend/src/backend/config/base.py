from typing import Literal

from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    postgres_db: str
    postgres_user: str
    postgres_password: str
    postgres_host: str
    postgres_port: int
    admin_session_secret: str

    cors_allow_origins: list[str]
    jwt_secret: str
    rate_limit_per_minute_anonymous: int = 10
    rate_limit_per_minute_authenticated: int = 100

    gemini_api_key: str | None = None
    gemini_live_model: str = "gemini-2.5-flash-native-audio-preview-12-2025"
    gemini_system_instruction: str | None = None
    cleaner_onboarding_storage_backend: Literal["gcs", "local"] = "gcs"
    cleaner_onboarding_local_upload_dir: str = ".local/cleaner-onboarding"
    cleaner_onboarding_upload_bucket: str | None = None
    cleaner_onboarding_upload_prefix: str = "cleaner-onboarding"
    cleaner_onboarding_identity_document_max_bytes: int = 8 * 1024 * 1024
    cleaner_onboarding_profile_picture_max_bytes: int = 5 * 1024 * 1024
    booking_photo_upload_prefix: str = "booking-photos"
    booking_photo_max_bytes: int = 8 * 1024 * 1024
    frontend_base_url: str = "http://localhost:3000"
    resend_api_key: str | None = None
    resend_from_email: str | None = None
    stripe_secret_key: str | None = None
    stripe_connect_webhook_secret: str | None = None
    stripe_webhook_secret: str | None = None

    celery_broker_url: str
    celery_result_backend: str
    celery_timezone: str = "UTC"
    celery_result_expires_seconds: int = 60 * 60  # 1 hour


settings = Settings()  # type: ignore[call-arg]
