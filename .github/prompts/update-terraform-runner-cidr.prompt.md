---
name: update-terraform-runner-cidr
description: Update infra/envs/prod/terraform.tfvars terraform_runner_cidr to the current public IPv4.
---

Task:

- Read `infra/envs/prod/terraform.tfvars` and locate `terraform_runner_cidr`.
- Fetch the current public IPv4 address using:

  ```bash
  curl -4 -s ifconfig.me
  ```

- Update `terraform_runner_cidr` to `<current-ip>/32` in
  `infra/envs/prod/terraform.tfvars`.
- Keep the change minimal (only that value unless the user explicitly asks for
  more).
- If the user explicitly asks to validate/deploy after updating, run:

  ```bash
  mise exec -- task -d infra tf:plan:prod
  ```

  and/or:

  ```bash
  mise exec -- task -d infra tf:apply:prod
  ```

Constraints:

- Use IPv4 (`curl -4`) because Cloud SQL authorized networks require an IPv4
  CIDR in this workflow.
- Do not change unrelated Terraform variables.
- If `curl -4 -s ifconfig.me` fails or returns empty output, report the failure
  and stop without editing the file.
- Show the previous and updated `terraform_runner_cidr` values.

Output:

- The detected public IPv4 address.
- The updated `terraform_runner_cidr` value in `infra/envs/prod/terraform.tfvars`.
- Whether plan/apply was run.
