# Infra (Terraform)

Terraform infrastructure for `CLA-25`: production deployment of the
Litestar backend on GCP using a Compute Engine VM plus Cloud SQL PostgreSQL.

## Scope (This Implementation)

- Cloud environment implemented: `prod` only
- Local `dev` remains Docker Compose + PostGIS
- No Terraform CI workflow changes in this ticket
- The backend runtime is VM-only (no container deployment for the Litestar
  server)
- No backend Dockerfile is required (the VM clones the repo and runs the app
  with `uv`)

This intentionally deviates from the original ticket wording that requested
both cloud `dev` and `prod`. The structure is modular so `infra/envs/dev` can
be added later without redesign.

## What Gets Provisioned

- Backend runtime (Compute Engine VM)
- Cloud SQL for PostgreSQL instance + app database
- Secret Manager secret containers (no secret versions)
- Runtime service account + least-privilege IAM grants
- PostGIS extension (`CREATE EXTENSION IF NOT EXISTS postgis`) via Terraform
  PostgreSQL provider during full apply

## Prerequisites

- `terraform` >= 1.7
- `gcloud` CLI authenticated to the target project
- Permissions to create Compute Engine, Cloud SQL, IAM, and Secret Manager
  resources
- For IAP-based SSH workflows: permission to use IAP TCP forwarding (for
  example, `roles/iap.tunnelResourceAccessor`)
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

Copy `infra/envs/prod/backend.hcl.example` to `infra/envs/prod/backend.hcl`
and update values.

## Configure Prod Variables

1. Copy `infra/envs/prod/terraform.tfvars.example` to
   `infra/envs/prod/terraform.tfvars`
2. Fill in your real project/region values
3. Set:

   - `vm_zone`
   - `vm_repo_ssh_url`
   - `vm_repo_branch`
   - `vm_github_deploy_key_secret_id`
   - `gemini_api_key_secret_id`

4. Set `terraform_runner_cidr` to the public IP/CIDR of the machine running
   Terraform (typically `/32`)
5. Review `vm_app_allowed_cidrs` explicitly:

   - `null` defaults to `["0.0.0.0/0"]` (public internet access to the VM's
     HTTP endpoint on port `80` via nginx)
   - Restrict it if the backend should not be publicly reachable
6. For HTTPS/WSS (recommended when frontend is hosted on HTTPS origins):

   - set `https_lb_enabled = true`
   - set `https_lb_domains = ["api.your-domain.com"]`
   - create a DNS A record for that domain pointing to Terraform output
     `https_lb_ip`
   - wait until output `https_lb_certificate_status` is `ACTIVE`

The backend process still runs on the VM's internal port `8000`; public
traffic is proxied through nginx on port `80`. This avoids mobile/carrier
issues with nonstandard ports while keeping the app runtime on an unprivileged
port.

Traveling operator options:

- Leave `vm_enable_iap_ssh = true` (default) so SSH access works via GCP IAP
  even when your hotspot/public IP changes
- If you want the app/admin reachable from anywhere without a tunnel, keep
  `vm_app_public_ingress_enabled = true` (default) and access the VM public URL
  on port `80`
- For TLS termination and `wss://` websocket compatibility, enable
  `https_lb_enabled` and use the load balancer domain from `https_lb_url`
- If you want admin/operator-only access, set `vm_app_public_ingress_enabled =
  false` and use an SSH tunnel instead

Why `terraform_runner_cidr` is required:

- PostGIS automation uses the Terraform PostgreSQL provider to connect over
  Cloud SQL public IP
- Cloud SQL authorized networks are restricted to this CIDR to keep the blast
  radius small

## Persistent Operator Setup (No Shell Exports Required)

You do not need to keep `PROJECT_ID`, `PROJECT_NUMBER`, or VM IPs exported in
your shell between sessions.

Use these as the durable sources of truth instead:

- `infra/envs/prod/terraform.tfvars`
  for project/region/VM settings
- `infra/envs/prod/backend.hcl`
  for Terraform state backend config
- Terraform outputs for runtime values (VM name/zone/IP/URL)

Recommended one-time `gcloud` setup (persists across shells):

```bash
gcloud config set project YOUR_PROJECT_ID
gcloud auth application-default set-quota-project YOUR_PROJECT_ID
```

Notes:

- `PROJECT_NUMBER` is usually not worth storing; derive it only when needed:

  ```bash
  gcloud projects describe YOUR_PROJECT_ID --format='value(projectNumber)'
  ```

- If your public IP changes, update:

  - `terraform_runner_cidr`
  - `vm_app_allowed_cidrs` (if you restricted it to your IP)

  in `infra/envs/prod/terraform.tfvars`, then apply.

Notes:

- `vm_ssh_allowed_cidrs` does not need to track your laptop IP if you use IAP
  SSH (default).
- `terraform_runner_cidr` still matters for Terraform applies in this repo
  because the PostgreSQL provider connects to Cloud SQL over the public IP for
  PostGIS setup.

## Day-to-Day Commands (Root Taskfile)

These commands are designed so you do not need to re-export shell variables.
They read Terraform outputs directly.

Terraform / outputs:

```bash
task infra:tf:output:prod
task infra:tf:output:prod -- -raw vm_app_url
task infra:tf:output:prod -- -raw https_lb_ip
task infra:tf:output:prod -- -raw https_lb_url
task infra:tf:output:prod -- -raw https_lb_certificate_status
```

VM operations:

```bash
task infra:vm:info:prod
task infra:vm:health:prod
task infra:vm:ssh:prod
task infra:vm:admin:tunnel:prod
task infra:vm:serial:prod
task infra:vm:status:prod
task infra:vm:logs:startup:prod
task infra:vm:logs:backend:prod
task infra:vm:logs:proxy:prod
task infra:vm:restart:backend:prod
task infra:vm:db:grants:prod
task infra:vm:deploy:main:prod
```

Tips:

- One-off remote command without opening a shell:

  ```bash
  task infra:vm:ssh:prod -- --command="sudo systemctl status clara-backend --no-pager"
  ```

- Open the Django/Litestar admin through a local tunnel (recommended when
  `vm_app_public_ingress_enabled = false`):

  ```bash
  task infra:vm:admin:tunnel:prod
  ```

  Then browse to `http://127.0.0.1:18000/admin`.

- For public access mode (`vm_app_public_ingress_enabled = true`), use:

  ```bash
  task infra:tf:output:prod -- -raw vm_app_url
  ```

  Then open `<vm_app_url>/admin`.

- For HTTPS load balancer mode (`https_lb_enabled = true`), use:

  ```bash
  task infra:tf:output:prod -- -raw https_lb_url
  task infra:tf:output:prod -- -raw https_lb_certificate_status
  ```

  Use `<https_lb_url>` as backend base URL for frontend envs and wait for
  certificate status `ACTIVE` before production traffic.

- `infra:vm:deploy:main:prod` pulls the latest `main` on the VM, runs
  `uv sync` in `/opt/clara/backend`, and restarts the backend service.
  The backend service restart runs migrations and re-applies DB grants before
  starting the app.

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
  -target=module.iam \
  -target=module.secrets \
  -target=module.cloud_sql
```

This creates:

- enabled APIs
- runtime service account + IAM roles
- Secret Manager secret containers
- Cloud SQL instance + app database

### Stage 2: Seed secret versions manually

Add secret versions for all runtime secrets before the full apply:

```bash
echo -n 'replace-with-app-db-password' | gcloud secrets versions add clara-prod-db-password --data-file=-
echo -n 'replace-with-postgres-admin-password' | gcloud secrets versions add clara-prod-db-admin-password --data-file=-
echo -n 'replace-with-jwt-secret' | gcloud secrets versions add clara-prod-jwt-secret --data-file=-
echo -n 'replace-with-admin-session-secret' | gcloud secrets versions add clara-prod-admin-session-secret --data-file=-
echo -n 'replace-with-gemini-api-key' | gcloud secrets versions add clara-prod-gemini-api-key --data-file=-
echo -n 'replace-with-resend-api-key' | gcloud secrets versions add clara-prod-resend-api-key --data-file=-
echo -n 'replace-with-stripe-secret-key' | gcloud secrets versions add clara-prod-stripe-secret-key --data-file=-
echo -n 'replace-with-stripe-platform-webhook-secret' | gcloud secrets versions add clara-prod-stripe-webhook-secret --data-file=-
echo -n 'replace-with-stripe-connect-webhook-secret' | gcloud secrets versions add clara-prod-stripe-connect-webhook-secret --data-file=-
```

Use your actual secret IDs if they differ from the examples.

If you run a full apply before adding secret versions, Terraform will fail
when reading the `latest` secret versions from Secret Manager. Run this stage
first, then rerun plan/apply.

Also add the GitHub deploy key secret containing the private SSH key used to
clone the repo on the VM:

```bash
gcloud secrets create clara-prod-github-deploy-key --replication-policy=automatic
gcloud secrets versions add clara-prod-github-deploy-key --data-file="$HOME/.ssh/clara_prod_vm_deploy_key"
```

For onboarding live websocket support, the backend also requires
`GEMINI_API_KEY` in the VM runtime env. Terraform injects this from the
`gemini_api_key_secret_id` secret.

The booking/payments flow also requires:

- `FRONTEND_BASE_URL` in `terraform.tfvars`
- `RESEND_FROM_EMAIL` in `terraform.tfvars`
- `RESEND_API_KEY` from `resend_api_key_secret_id`
- `STRIPE_SECRET_KEY` from `stripe_secret_key_secret_id`
- `STRIPE_WEBHOOK_SECRET` from `stripe_webhook_secret_id`
- `STRIPE_CONNECT_WEBHOOK_SECRET` from `stripe_connect_webhook_secret_id`

### Stage 3: Full apply (users, PostGIS, VM runtime)

Using Taskfile:

```bash
task infra:tf:plan:prod -- -var-file=terraform.tfvars
task infra:tf:apply:prod -- -var-file=terraform.tfvars
```

This creates/updates:

- app DB user password
- `postgres` admin password
- PostGIS extension in the app database
- Compute Engine VM, firewall rules, startup bootstrap, Cloud SQL Auth Proxy,
  and `systemd` backend service
- Optional global HTTPS load balancer + managed certificate (when
  `https_lb_enabled = true`)

## Subsequent Deployments (After Initial Setup)

Once the first staged deployment is complete (bootstrap apply + secret seeding +
full apply), most future infra deployments are the standard Terraform
plan/apply flow:

```bash
task infra:tf:plan:prod
task infra:tf:apply:prod
```

Terraform automatically loads `terraform.tfvars` from `infra/envs/prod`, so the
explicit `-var-file=terraform.tfvars` flag is optional when using the default
filename. Keep passing `-- -var-file=...` only if you are using a non-default
vars file.

If Terraform updates startup scripts, VM metadata, or other instance-level
configuration, you may need a reset/restart afterward depending on what
changed.

### Soft vs Hard reset (prod VM)

Soft reset (backend service only; no VM reboot):

```bash
task infra:vm:restart:backend:prod
```

- Restarts only the `clara-backend` systemd service
- Does not reboot the VM
- Does not re-run the GCE startup script
- Best for app/process recovery after code/env changes already present on the VM

Hard reset (full VM reboot; startup script runs on boot):

```bash
task infra:vm:reset:prod
```

- Reboots the Compute Engine VM
- Re-runs the GCE startup script during boot
- Reconciles VM bootstrapping steps (repo/services/proxy setup)
- Use when instance-level provisioning or startup-script behavior needs to be
  re-applied

Optional middle ground (re-run startup script without reboot):

```bash
task infra:vm:bootstrap:prod
```

## VM Runtime (Private GitHub Repo + git clone)

The VM startup script bootstraps everything on first create (and on subsequent
boots, it safely reconciles the repo and services):

- installs `git`, build tools, and `uv`
- fetches secrets from Secret Manager using the VM service account
- configures the GitHub deploy key and `known_hosts`
- clones the private repo and checks out `vm_repo_branch`
- installs Cloud SQL Auth Proxy
- writes `/etc/clara/backend.env`
- runs database migrations via `postgres` admin credentials
- re-applies grants/default privileges for the app DB user after migrations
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
terraform -chdir=infra/envs/prod output -raw https_lb_ip
terraform -chdir=infra/envs/prod output -raw https_lb_url
terraform -chdir=infra/envs/prod output -raw https_lb_certificate_status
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

## Rollback

Pull a previous known-good commit/branch on the VM and restart the backend
service (or restore the VM from snapshot, if you add snapshots later).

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

## Runtime Env Contract (VM)

Terraform injects the backend's existing `POSTGRES_*` env vars (plus secrets)
instead of introducing a required `DATABASE_URL`.

Terraform configures a Cloud SQL Auth Proxy systemd service on the VM and the
backend uses:

- `POSTGRES_HOST=127.0.0.1`
- `POSTGRES_PORT=5432`
