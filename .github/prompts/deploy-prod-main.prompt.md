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

2. Activate mise (all tools including `terraform` are managed via mise):

   ```bash
   eval "$(mise activate bash)"
   ```

3. Run the single-source deployment workflow:

   ```bash
   task infra:deploy:main:prod
   ```

Preflight:

- `task infra:deploy:main:prod` now syncs the live prod backend instance-group
  name into local `infra/envs/prod/terraform.tfvars` before applying.
- This value is environment-local and must not be committed.

What this task includes:

- Syncs `https_lb_backend_instance_group_name` in
  `infra/envs/prod/terraform.tfvars` from the current Terraform state so the
  existing HTTPS load balancer backend instance group stays pinned.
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
- The deploy task now fails if the prod plan tries to replace
  `module.compute_vm[0].google_compute_instance.this` or
  `google_compute_instance_group.https_lb_backend[0]`.
- Only bypass that guard intentionally with
  `ALLOW_PROD_INFRA_REPLACEMENTS=1 task infra:deploy:main:prod`.
- If any step fails, report the exact failing command and error output.

Output:

- Detected public IPv4 and updated `terraform_runner_cidr` value.
- Terraform apply summary.
- Backend deploy status and final health-check result.
