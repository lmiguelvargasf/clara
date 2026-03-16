# Clara 🧼

![Python](https://img.shields.io/badge/Python-3.14-3776AB?style=for-the-badge&logo=python&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6?style=for-the-badge&logo=typescript&logoColor=white)
![Next.js](https://img.shields.io/badge/Next.js-16-000000?style=for-the-badge&logo=nextdotjs&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind%20CSS-4-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-18-4169E1?style=for-the-badge&logo=postgresql&logoColor=white)
![Terraform](https://img.shields.io/badge/Terraform-1.14-844FBA?style=for-the-badge&logo=terraform&logoColor=white)
![Task](https://img.shields.io/badge/Task-3.48-24B8EB?style=for-the-badge&logo=task&logoColor=white)
![Stripe](https://img.shields.io/badge/Stripe-Payments-635BFF?style=for-the-badge&logo=stripe&logoColor=white)
![Resend](https://img.shields.io/badge/Resend-Email-000000?style=for-the-badge&logo=resend&logoColor=white)
![Gemini](https://img.shields.io/badge/Gemini-AI-8E75B2?style=for-the-badge&logo=googlegemini&logoColor=white)
![Google Cloud](https://img.shields.io/badge/Google%20Cloud-GCP-4285F4?style=for-the-badge&logo=googlecloud&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?style=for-the-badge&logo=docker&logoColor=white)

Clara is a full-stack cleaning marketplace platform.

- `frontend/` is the customer and admin web app.
- `backend/` is the API, admin backend, and background job system.
- `infra/` is production infrastructure code.

This repository is public for hackathon judging and review only. It is not
open source.

This README is intentionally focused on local development. For production
deployment, use [docs/deployment.md](docs/deployment.md).

## Authors

- Miguel Vargas
- Nanci Abarca

## What We Use

### Application stack

- Backend: Python 3.14, Litestar, Advanced Alchemy, PostgreSQL 18 with PostGIS,
  Redis, Celery, Flower
- Frontend: Next.js 16, React 19, TypeScript 5, Tailwind CSS 4, Motion
- Integrations in the codebase: Gemini, Stripe, Resend, Google Cloud Storage

### Developer tooling

- `mise` for tool versions
- `task` for project commands
- `uv` for backend dependencies
- `pnpm` for frontend dependencies
- Docker Compose for local Postgres and Redis
- `pre-commit` for Git hooks
- `ruff` and `ty` for Python quality checks
- Biome for frontend formatting and linting
- Vitest, Playwright, and Storybook for frontend testing and UI work

The root [Taskfile.yml](Taskfile.yml) is the source of truth for project
workflows.

## Repository Layout

- `frontend/`: Next.js application
- `backend/`: Litestar application, Celery worker, migrations, tests
- `infra/`: Terraform and production runtime tasks
- `docs/`: supporting project docs

Service-specific details live in:

- [backend/README.md](backend/README.md)
- [frontend/README.md](frontend/README.md)
- [infra/README.md](infra/README.md)

## Quick Start

### Prerequisites

- Docker Desktop running locally
- `bash` or `zsh` if you want to use `./setup.sh`

Everything else is installed through `mise`.

### Recommended setup

Run:

```bash
./setup.sh
```

If the script is not executable yet:

```bash
chmod +x setup.sh
./setup.sh
```

The setup script:

- installs the toolchain with `mise`
- installs Git hooks
- copies the local env templates if they do not exist yet
- installs backend and frontend dependencies
- installs Playwright browsers
- runs database migrations
- creates a local admin user: `admin@local.dev` / `admin`

If this is the first time `mise` has been installed on your machine, open a new
shell before running `task ...` commands.

### Start the app

Run these in separate terminals:

```bash
task backend:dev
task frontend:dev
```

The root backend task starts local Postgres and Redis automatically when
needed.

Local URLs:

- App: <http://localhost:3000>
- API health: <http://localhost:8000/health>
- Admin: <http://localhost:8000/admin>

### Stripe Webhooks

If you are working on payments locally, add these values in `backend/.env`:

- `STRIPE_SECRET_KEY`
- `STRIPE_WEBHOOK_SECRET`
- `STRIPE_CONNECT_WEBHOOK_SECRET`

Webhook endpoints used by the backend:

- Platform webhook: `POST http://localhost:8000/api/payments/webhook`
- Connect webhook: `POST http://localhost:8000/api/payments/connect-webhook`

Forward Stripe events with the Stripe CLI:

```bash
stripe listen --forward-to http://localhost:8000/api/payments/webhook
stripe listen --forward-connect-to http://localhost:8000/api/payments/connect-webhook
```

Each command prints a `whsec_...` signing secret. Copy those into
`STRIPE_WEBHOOK_SECRET` and `STRIPE_CONNECT_WEBHOOK_SECRET`.

## Manual Setup

Use this only if you do not want `./setup.sh`.

1. Install `mise` and activate it in your shell.

   Use the official docs if you do not already have it:
   <https://mise.jdx.dev/getting-started.html>

1. Trust the repo config and install the managed toolchain:

   ```bash
   mise trust
   mise install -y
   ```

1. Install Git hooks:

   ```bash
   mise exec -- pre-commit install
   ```

1. Create local env files:

   ```bash
   cp .env.example .env
   cp backend/.env.example backend/.env
   cp frontend/.env.local.example frontend/.env.local
   ```

1. Install dependencies:

   ```bash
   mise exec -- task backend:install
   mise exec -- task frontend:install
   ```

1. Create a local admin user:

   ```bash
   mise exec -- task backend:create-admin-user -- --email admin@local.dev --password admin
   ```

Then start the services with the commands from the previous section.

## Local Configuration

The default env files are enough to boot the app locally.

You only need to add extra values when you are working on the related feature:

- `GEMINI_API_KEY` in `backend/.env` for live onboarding and cleaning estimate
  flows
- Stripe secrets for payment and webhook flows
- `RESEND_API_KEY` for email flows
- Google Cloud Storage settings if you want onboarding uploads stored outside
  the local filesystem

## Common Commands

Use the root tasks unless you have a reason to work inside a service directly.

```bash
task infra:env
task validate
task backend:test
task frontend:test:unit:run
task frontend:test:e2e
task frontend:storybook:dev
task infra:down
```

To see everything available:

```bash
task --list
```

## Related Docs

- Local backend notes: [backend/README.md](backend/README.md)
- Local frontend notes: [frontend/README.md](frontend/README.md)
- Production deployment: [docs/deployment.md](docs/deployment.md)
- Production infrastructure reference: [infra/README.md](infra/README.md)

## License

All rights reserved. See [LICENSE](LICENSE).
