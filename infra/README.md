# Infra (Terraform)

Terraform infrastructure for `CLA-25`: production deployment of the
Litestar backend on GCP using Cloud Run + Cloud SQL PostgreSQL.

## Scope (This Implementation)

- Cloud environment implemented: `prod` only
- Local `dev` remains Docker Compose + PostGIS
- No Cloud Build resources (Artifact Registry only)
- No Terraform CI workflow changes in this ticket
- No backend Dockerfile in this ticket (Terraform deploys a prebuilt image)

This intentionally deviates from the original ticket wording that requested
both cloud `dev` and `prod`. The structure is modular so `infra/envs/dev` can
be added later without redesign.

## What Gets Provisioned

- Cloud Run service (backend API)
- Cloud SQL for PostgreSQL instance + app database
- Artifact Registry Docker repository
- Secret Manager secret containers (no secret versions)
- Cloud Run service account + least-privilege IAM grants
- PostGIS extension (`CREATE EXTENSION IF NOT EXISTS postgis`) via Terraform
  PostgreSQL provider during full apply

## Prerequisites

- `terraform` >= 1.7
- `gcloud` CLI authenticated to the target project
- Permissions to create Cloud Run, Cloud SQL, IAM, Secret Manager, and
  Artifact Registry resources
- A prebuilt backend container image pushed to Artifact Registry (or another
  registry) that:

  - listens on Cloud Run's `PORT` env var
  - binds to `0.0.0.0`
  - serves `GET /health`

## State Backend (GCS)

This repo uses a remote GCS backend for Terraform state.

### 1) Bootstrap the state bucket manually

Example (replace values):

```bash
gcloud storage buckets create gs://replace-with-terraform-state-bucket \
  --project=replace-with-gcp-project-id \
  --location=us-central1 \
  --uniform-bucket-level-access

gcloud storage buckets update gs://replace-with-terraform-state-bucket \
  --versioning
```

### 2) Create local backend config

Copy `/Users/m/mathsistor/clara/infra/envs/prod/backend.hcl.example` to
`backend.hcl` and update values.

## Configure Prod Variables

1. Copy `/Users/m/mathsistor/clara/infra/envs/prod/terraform.tfvars.example`
   to `terraform.tfvars`
2. Fill in your real project/region/image values
3. Set `terraform_runner_cidr` to the public IP/CIDR of the machine running
   Terraform (typically `/32`)

Why `terraform_runner_cidr` is required:

- PostGIS automation uses the Terraform PostgreSQL provider to connect over
  Cloud SQL public IP
- Cloud SQL authorized networks are restricted to this CIDR to keep the blast
  radius small

## Apply Workflow (Staged)

Because secrets are created as containers only (no versions) and PostGIS
automation needs DB credentials, the first deployment is intentionally staged.

### Stage 1: Bootstrap apply (prerequisites only)

Using Taskfile (recommended):

```bash
task infra:tf:init:prod
task infra:tf:apply:prod:bootstrap -- -var-file=terraform.tfvars
```

Direct Terraform equivalent:

```bash
terraform -chdir=infra/envs/prod init -backend-config=backend.hcl
terraform -chdir=infra/envs/prod apply \
  -var-file=terraform.tfvars \
  -var='bootstrap_mode=true' \
  -target=google_project_service.required \
  -target=module.artifact_registry \
  -target=module.iam \
  -target=module.secrets \
  -target=module.cloud_sql
```

This creates:

- enabled APIs
- Artifact Registry repo
- Cloud Run service account + IAM roles
- Secret Manager secret containers
- Cloud SQL instance + app database

### Stage 2: Seed secret versions manually

Add secret versions for all runtime secrets before the full apply:

```bash
echo -n 'replace-with-app-db-password' | gcloud secrets versions add clara-prod-db-password --data-file=-
echo -n 'replace-with-postgres-admin-password' | gcloud secrets versions add clara-prod-db-admin-password --data-file=-
echo -n 'replace-with-jwt-secret' | gcloud secrets versions add clara-prod-jwt-secret --data-file=-
echo -n 'replace-with-admin-session-secret' | gcloud secrets versions add clara-prod-admin-session-secret --data-file=-
```

Use your actual secret IDs if they differ from the examples.

### Stage 3: Full apply (users, PostGIS, Cloud Run)

Using Taskfile:

```bash
task infra:tf:plan:prod -- -var-file=terraform.tfvars
task infra:tf:apply:prod -- -var-file=terraform.tfvars
```

This creates/updates:

- app DB user password
- `postgres` admin password
- PostGIS extension in the app database
- Cloud Run service and public invoker IAM binding (if enabled)

## Deploying A New Image

Update `container_image` in `terraform.tfvars` (or pass it on the CLI), then
apply:

```bash
task infra:tf:apply:prod -- -var-file=terraform.tfvars
```

## Rollback

Set `container_image` back to a previous known-good tag (or digest) and
re-apply.

## Validate / Check

Formatting:

```bash
task infra:tf:fmt
```

Validation (after `init`):

```bash
task infra:tf:validate:prod
```

## Destroy Notes (Prod)

Destroy is supported, but Cloud SQL deletion protection is enabled by default.

If you truly need teardown:

1. set `cloud_sql_deletion_protection = false`
2. apply
3. run destroy

Taskfile command:

```bash
task infra:tf:destroy:prod -- -var-file=terraform.tfvars
```

## Runtime Env Contract (Cloud Run)

Terraform injects the backend's existing `POSTGRES_*` env vars (plus secrets)
instead of introducing a required `DATABASE_URL`.

Cloud SQL connector integration is mounted under `/cloudsql`, and Terraform
sets:

- `POSTGRES_HOST=/cloudsql/<project>:<region>:<instance>`
- `POSTGRES_PORT=5432`

A small backend config change in this ticket makes the SQLAlchemy asyncpg
connection string socket-aware when `POSTGRES_HOST` starts with `/`.
