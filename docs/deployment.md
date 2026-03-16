# Production Deployment

Clara production is deployed on GCP, not Render.

This is the onboarding guide for the current production setup. Keep provider-
specific deployment details here so `README.md` stays high level.

## Current Setup

- Backend runtime: GCP Compute Engine VM
- Database: GCP Cloud SQL for PostgreSQL
- Secrets: GCP Secret Manager
- Infra management: Terraform in `infra/envs/prod`
- App process on the VM: `clara-backend` systemd service
- Database connection on the VM: Cloud SQL Auth Proxy
- Public entrypoint: nginx on port `80`
- Frontend: separate deployment that points to the GCP backend URL

Important context:

- Local development still uses Docker Compose. The `infra/` directory is for
  production infrastructure.
- The backend is deployed directly on the VM from a Git checkout in
  `/opt/clara`; it is not deployed as a container.
- If the frontend is served over HTTPS, the recommended production backend URL
  is the optional HTTPS load balancer URL, not the VM's plain HTTP URL.

## Files That Matter

- `infra/envs/prod/backend.hcl`: Terraform remote state config
- `infra/envs/prod/terraform.tfvars`: environment-local production values
- `infra/envs/prod/terraform.tfvars.example`: starting template
- `infra/Taskfile.yml`: low-level Terraform and VM tasks
- `infra/README.md`: full Terraform reference
- `.github/prompts/deploy-prod-main.prompt.md`: standard production deploy flow

Do not commit `infra/envs/prod/backend.hcl` or `infra/envs/prod/terraform.tfvars`.

## First-Time Setup

### 1. Prepare tooling and GCP access

Run these from the repo root:

```bash
mise install -y
gcloud auth login
gcloud auth application-default login
gcloud config set project YOUR_PROJECT_ID
```

### 2. Configure Terraform state

Create a GCS bucket for Terraform state once, then copy the backend config:

```bash
cp infra/envs/prod/backend.hcl.example infra/envs/prod/backend.hcl
```

Fill in the real bucket/prefix values in `infra/envs/prod/backend.hcl`.

### 3. Configure production variables

Start from the example file:

```bash
cp infra/envs/prod/terraform.tfvars.example infra/envs/prod/terraform.tfvars
```

At minimum, review and set these values:

- `project_id`
- `region`
- `vm_zone`
- `frontend_base_url`
- `cors_allow_origins`
- `resend_from_email`
- `vm_repo_ssh_url`
- `vm_repo_branch`
- `vm_github_deploy_key_secret_id`
- `terraform_runner_cidr`

Optional but important:

- Enable `https_lb_enabled = true` and set `https_lb_domains` if the frontend
  will call the backend from an HTTPS origin.
- Keep `vm_enable_iap_ssh = true` unless you have a reason to disable IAP SSH.

Why `terraform_runner_cidr` matters:

- Terraform uses the PostgreSQL provider to set up PostGIS on Cloud SQL.
- That provider connects through the Cloud SQL public IP, so the machine
  running Terraform must be allowlisted.
- You can refresh this value with:

  ```bash
  task infra:tf:update-runner-cidr:prod
  ```

### 4. Bootstrap the GCP resources

Use the root Taskfile entrypoints:

```bash
task infra:tf:init:prod
task infra:tf:apply:prod:bootstrap
```

This bootstrap step creates:

- required GCP APIs
- runtime IAM/service account
- Clara runtime Secret Manager secret containers
- Cloud SQL instance and app database

### 5. Add secret versions

Terraform creates the Clara runtime secret containers, but you still need to
add the actual secret values manually before the full apply.

Example:

```bash
echo -n 'replace-with-value' | gcloud secrets versions add clara-prod-db-password --data-file=-
```

Required secrets:

- app DB password
- Cloud SQL admin password
- JWT secret
- admin session secret
- Gemini API key
- Resend API key
- Stripe secret key
- Stripe webhook secret
- Stripe Connect webhook secret

If these secret versions do not exist yet, the full Terraform apply will fail.

The GitHub deploy key is separate. If the secret does not already exist, create
it first and then add the private key that the VM uses for `git clone`:

```bash
gcloud secrets create YOUR_VM_GITHUB_DEPLOY_KEY_SECRET_ID --replication-policy=automatic
gcloud secrets versions add YOUR_VM_GITHUB_DEPLOY_KEY_SECRET_ID --data-file="$HOME/.ssh/clara_prod_vm_deploy_key"
```

### 6. Run the full apply

```bash
task infra:tf:plan:prod
task infra:tf:apply:prod
```

This step creates or updates:

- the VM
- firewall rules
- Cloud SQL Auth Proxy on the VM
- nginx
- the `clara-backend` systemd service
- PostGIS
- the optional HTTPS load balancer

## Standard Deployment

For normal production deploys, use the single-source workflow from the repo
root:

```bash
git switch main
git pull --ff-only
eval "$(mise activate bash)"
task infra:deploy:main:prod
```

What this task does:

- syncs the current HTTPS load balancer backend instance group pin
- updates `terraform_runner_cidr` to your current public IPv4 `/32`
- applies Cloud SQL first to avoid allowlist drift issues
- runs the full Terraform plan/apply
- deploys the latest `main` branch on the VM
- restarts `clara-backend`
- verifies `GET /health`

The VM deploy task updates `/opt/clara`, runs `uv sync` in
`/opt/clara/backend`, and restarts the service. Migrations and DB grant
reconciliation run automatically before the app starts.

## Useful Commands

```bash
task infra:vm:info:prod
task infra:vm:health:prod
task infra:vm:ssh:prod
task infra:vm:status:prod
task infra:vm:logs:backend:prod
task infra:vm:logs:startup:prod
task infra:vm:restart:backend:prod
task infra:vm:deploy:main:prod
```

Useful access patterns:

- Private admin access: `task infra:vm:admin:tunnel:prod`, then open
  `http://127.0.0.1:18000/admin`
- Public VM URL: `task infra:tf:output:prod -- -raw vm_app_url`
- HTTPS load balancer URL: `task infra:tf:output:prod -- -raw https_lb_url`

## Frontend Notes

- Set `NEXT_PUBLIC_REST_ENDPOINT` to the production backend base URL plus
  `/api`.
- If HTTPS load balancing is enabled, use `https_lb_url`.
- If HTTPS load balancing is not enabled, the fallback is `vm_app_url`, which
  is plain HTTP from the VM.

## References

- [`infra/README.md`](../infra/README.md)
- [`.github/prompts/deploy-prod-main.prompt.md`](../.github/prompts/deploy-prod-main.prompt.md)
