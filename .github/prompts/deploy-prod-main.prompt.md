---
name: deploy-prod-main
description: Refresh prod Terraform runner CIDR and deploy the latest main backend to production.
---

Task:

- Deploy the latest `main` branch to production with the standard recovery path
  for Cloud SQL allowlist drift.
- Run this workflow from the repository root.

Steps:

1. Sync local `main`:

   ```bash
   git switch main
   git pull --ff-only
   ```

2. Run the single-source deployment workflow:

   ```bash
   task infra:deploy:main:prod
   ```

What this task includes:

- Updates `infra/envs/prod/terraform.tfvars` `terraform_runner_cidr` to the
  current public IPv4 `/32` using `curl -4 -s ifconfig.me`.
- Applies `module.cloud_sql` first (targeted) to refresh authorized networks
  and avoid PostGIS connectivity failures when IP changes.
- Runs full Terraform plan/apply for prod.
- Deploys latest `main` on the prod VM and restarts backend service.
- Verifies backend health (`/health`).

Constraints:

- Use Taskfile tasks as source of truth; do not replace this workflow with ad
  hoc Terraform/gcloud command sequences.
- Do not commit `infra/envs/prod/terraform.tfvars` (it is environment-local).
- If any step fails, report the exact failing command and error output.

Output:

- Detected public IPv4 and updated `terraform_runner_cidr` value.
- Terraform apply summary.
- Backend deploy status and final health-check result.
