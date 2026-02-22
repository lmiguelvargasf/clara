# Infra (Terraform)

Terraform infrastructure for `CLA-25`: production deployment of the
Litestar backend on GCP using either Cloud Run or a Compute Engine VM,
plus Cloud SQL PostgreSQL.

## Scope (This Implementation)

- Cloud environment implemented: `prod` only
- Local `dev` remains Docker Compose + PostGIS
- No Cloud Build resources (Artifact Registry only)
- No Terraform CI workflow changes in this ticket
- Cloud runtime can be selected per environment via `runtime_platform`
  (`cloud_run` or `vm`)
- No backend Dockerfile is required for VM runtime (the VM clones the repo and
  runs the app with `uv`)

This intentionally deviates from the original ticket wording that requested
both cloud `dev` and `prod`. The structure is modular so `infra/envs/dev` can
be added later without redesign.

## What Gets Provisioned

- Backend runtime (Cloud Run service or Compute Engine VM)
- Cloud SQL for PostgreSQL instance + app database
- Artifact Registry Docker repository
- Secret Manager secret containers (no secret versions)
- Runtime service account + least-privilege IAM grants
- PostGIS extension (`CREATE EXTENSION IF NOT EXISTS postgis`) via Terraform
  PostgreSQL provider during full apply

## Prerequisites

- `terraform` >= 1.7
- `gcloud` CLI authenticated to the target project
- Permissions to create Cloud Run, Cloud SQL, IAM, Secret Manager, and
  Artifact Registry resources
- For `runtime_platform=cloud_run`: a prebuilt backend container image pushed
  to Artifact Registry (or another registry) that:

  - listens on Cloud Run's `PORT` env var
  - binds to `0.0.0.0`
  - serves `GET /health`

- For `runtime_platform=vm`:

  - A private GitHub deploy key added to the repo as a read-only deploy key
  - The private deploy key stored in Secret Manager (for example,
    `clara-prod-github-deploy-key`)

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
2. Fill in your real project/region values and select `runtime_platform`
3. If `runtime_platform=cloud_run`, set `container_image`
4. If `runtime_platform=vm`, set:

   - `vm_zone`
   - `vm_repo_ssh_url`
   - `vm_repo_branch`
   - `vm_github_deploy_key_secret_id`

5. Set `terraform_runner_cidr` to the public IP/CIDR of the machine running
   Terraform (typically `/32`)

Why `terraform_runner_cidr` is required:

- PostGIS automation uses the Terraform PostgreSQL provider to connect over
  Cloud SQL public IP
- Cloud SQL authorized networks are restricted to this CIDR to keep the blast
  radius small

## Persistent Operator Setup (No Shell Exports Required)

You do not need to keep `PROJECT_ID`, `PROJECT_NUMBER`, or VM IPs exported in
your shell between sessions.

Use these as the durable sources of truth instead:

- `/Users/m/mathsistor/clara/infra/envs/prod/terraform.tfvars`
  for project/region/runtime settings
- `/Users/m/mathsistor/clara/infra/envs/prod/backend.hcl`
  for Terraform state backend config
- Terraform outputs for runtime values (VM name/zone/IP/URL)

Recommended one-time `gcloud` setup (persists across shells):

```bash
gcloud config set project clara-prod-hack
gcloud auth application-default set-quota-project clara-prod-hack
```

Notes:

- `PROJECT_NUMBER` is usually not worth storing; derive it only when needed:

  ```bash
  gcloud projects describe clara-prod-hack --format='value(projectNumber)'
  ```

- If your public IP changes, update:

  - `terraform_runner_cidr`
  - `vm_ssh_allowed_cidrs`
  - `vm_app_allowed_cidrs` (if you restricted it to your IP)

  in `/Users/m/mathsistor/clara/infra/envs/prod/terraform.tfvars`, then apply.

## Day-to-Day Commands (Root Taskfile)

These commands are designed so you do not need to re-export shell variables.
They read Terraform outputs directly.

Terraform / outputs:

```bash
task infra:tf:output:prod
task infra:tf:output:prod -- -raw vm_app_url
```

VM operations:

```bash
task infra:vm:info:prod
task infra:vm:health:prod
task infra:vm:ssh:prod
task infra:vm:serial:prod
task infra:vm:status:prod
task infra:vm:logs:startup:prod
task infra:vm:logs:backend:prod
task infra:vm:logs:proxy:prod
task infra:vm:restart:backend:prod
task infra:vm:deploy:main:prod
```

Tips:

- One-off remote command without opening a shell:

  ```bash
  task infra:vm:ssh:prod -- --command="sudo systemctl status clara-backend --no-pager"
  ```

- `infra:vm:deploy:main:prod` pulls the latest `main` on the VM, runs
  `uv sync` in `/opt/clara/backend`, and restarts the backend service.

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

If using `runtime_platform=vm`, also add the GitHub deploy key secret
containing the private SSH key used to clone the repo on the VM:

```bash
gcloud secrets create clara-prod-github-deploy-key --replication-policy=automatic
gcloud secrets versions add clara-prod-github-deploy-key --data-file="$HOME/.ssh/clara_prod_vm_deploy_key"
```

### Stage 3: Full apply (users, PostGIS, runtime)

Using Taskfile:

```bash
task infra:tf:plan:prod -- -var-file=terraform.tfvars
task infra:tf:apply:prod -- -var-file=terraform.tfvars
```

This creates/updates:

- app DB user password
- `postgres` admin password
- PostGIS extension in the app database
- Cloud Run service and public invoker IAM binding (when `runtime_platform=cloud_run`)
- Compute Engine VM, firewall rules, startup bootstrap, Cloud SQL Auth Proxy,
  and `systemd` backend service (when `runtime_platform=vm`)

## VM Runtime (Private GitHub Repo + git clone)

When `runtime_platform = "vm"`, the VM startup script bootstraps everything on
first create (and on subsequent boots, it safely reconciles the repo and
services):

- installs `git`, build tools, and `uv`
- fetches secrets from Secret Manager using the VM service account
- configures the GitHub deploy key and `known_hosts`
- clones the private repo and checks out `vm_repo_branch`
- installs Cloud SQL Auth Proxy
- writes `/etc/clara/backend.env`
- runs database migrations via `postgres` admin credentials
- starts the backend with `systemd`

Important:

- The VM service account must have `roles/secretmanager.secretAccessor` and
  `roles/cloudsql.client` (Terraform grants these).
- The backend process itself uses the app DB user credentials; migrations use
  the `postgres` admin secret for reliability.

### VM smoke checks

After a VM deployment apply:

```bash
terraform -chdir=infra/envs/prod output -raw vm_public_ip
terraform -chdir=infra/envs/prod output -raw vm_app_url
```

SSH in and inspect:

```bash
gcloud compute ssh "$(terraform -chdir=infra/envs/prod output -raw vm_instance_name)" \
  --zone "$(terraform -chdir=infra/envs/prod output -raw vm_zone)"

sudo systemctl status cloud-sql-proxy
sudo systemctl status clara-backend
sudo journalctl -u clara-backend -n 200 --no-pager
curl http://127.0.0.1:8000/health
```

### VM app updates (no Docker)

The current automation handles first boot and reboot reconciliation. To roll a
new app version on the VM, rebooting the VM will re-run the startup script and
pull the latest `vm_repo_branch`, or you can SSH and update manually:

```bash
sudo -u clara -H bash -lc 'cd /opt/clara && git fetch origin && git checkout main && git reset --hard origin/main'
sudo -u clara -H /home/clara/.local/bin/uv sync --directory /opt/clara/backend
sudo systemctl restart clara-backend
```

## Deploying A New Image (Cloud Run only)

Update `container_image` in `terraform.tfvars` (or pass it on the CLI), then
apply (only relevant when `runtime_platform = "cloud_run"`):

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

## Runtime Env Contract (Cloud Run and VM)

Terraform injects the backend's existing `POSTGRES_*` env vars (plus secrets)
instead of introducing a required `DATABASE_URL`.

For Cloud Run, Cloud SQL connector integration is mounted under `/cloudsql`,
and Terraform sets:

- `POSTGRES_HOST=/cloudsql/<project>:<region>:<instance>`
- `POSTGRES_PORT=5432`

A small backend config change in this ticket makes the SQLAlchemy asyncpg
connection string socket-aware when `POSTGRES_HOST` starts with `/`.

For VM runtime, Terraform configures a Cloud SQL Auth Proxy systemd service on
the VM and the backend uses:

- `POSTGRES_HOST=127.0.0.1`
- `POSTGRES_PORT=5432`
