# Backend

Runs locally using `uv`. Docker Compose is used only for the database.
See the [project root README](../README.md) for setup instructions.

## Access

- [Health Check](http://localhost:8000/health)
- [Admin UI](http://localhost:8000/admin)

## Onboarding Live API

- WebSocket endpoint: `ws://localhost:8000/api/onboarding/live`
- Requires `GEMINI_API_KEY` in `backend/.env` for Gemini Live integration.

## Cleaner Onboarding API

- REST endpoint: `POST /api/cleaner-onboarding/apply`
- Local development defaults to `CLEANER_ONBOARDING_STORAGE_BACKEND=local`,
  which stores uploads under `backend/.local/cleaner-onboarding`.
- Use `CLEANER_ONBOARDING_STORAGE_BACKEND=gcs` plus
  `CLEANER_ONBOARDING_UPLOAD_BUCKET` to test against Google Cloud Storage.

## Tooling

- **[Advanced Alchemy][]** – ORM and database migrations
- **[ruff][]** – Linting and formatting
- **[pytest][]** – Testing
- **[pytest-cov][]** – Test coverage
- **[ty][]** – Static type checking

[Advanced Alchemy]: https://docs.advanced-alchemy.litestar.dev/latest/
[pytest]: https://docs.pytest.org/
[pytest-cov]: https://pytest-cov.readthedocs.io/en/latest/readme.html
[ruff]: https://docs.astral.sh/ruff/
[ty]: https://docs.astral.sh/ty/
