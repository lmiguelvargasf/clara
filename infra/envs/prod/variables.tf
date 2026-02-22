variable "bootstrap_mode" {
  description = "Bootstrap mode provisions only prerequisites (no DB users, PostGIS, or runtime service)."
  type        = bool
  default     = false
}

variable "runtime_platform" {
  description = "Backend runtime platform to provision after bootstrap (cloud_run or vm)."
  type        = string
  default     = "cloud_run"

  validation {
    condition     = contains(["cloud_run", "vm"], var.runtime_platform)
    error_message = "runtime_platform must be either \"cloud_run\" or \"vm\"."
  }
}

variable "project_id" {
  description = "Existing GCP project ID for production infrastructure."
  type        = string
}

variable "region" {
  description = "GCP region for Cloud Run, Cloud SQL, and Artifact Registry."
  type        = string
}

variable "env" {
  description = "Environment name used for naming and labels."
  type        = string
  default     = "prod"
}

variable "service_name" {
  description = "Logical backend service name used for naming resources."
  type        = string
}

variable "container_image" {
  description = "Full Artifact Registry image reference including tag or digest."
  type        = string
}

variable "artifact_registry_repository_id" {
  description = "Artifact Registry repository ID used for backend images."
  type        = string
}

variable "db_name" {
  description = "Application database name."
  type        = string
}

variable "db_user" {
  description = "Application database user name."
  type        = string
}

variable "db_password_secret_id" {
  description = "Secret Manager secret ID for the application DB password."
  type        = string
}

variable "db_admin_password_secret_id" {
  description = "Secret Manager secret ID for the postgres admin password."
  type        = string
}

variable "jwt_secret_id" {
  description = "Secret Manager secret ID for JWT signing."
  type        = string
}

variable "admin_session_secret_id" {
  description = "Secret Manager secret ID for the admin session middleware."
  type        = string
}

variable "terraform_runner_cidr" {
  description = "Authorized network CIDR for the machine running Terraform PostgreSQL provider (for example, 203.0.113.10/32)."
  type        = string
}

variable "cloud_sql_tier" {
  description = "Cloud SQL machine tier."
  type        = string
  default     = "db-custom-1-3840"
}

variable "cloud_sql_database_version" {
  description = "Cloud SQL PostgreSQL version."
  type        = string
  default     = "POSTGRES_16"
}

variable "cloud_sql_edition" {
  description = "Cloud SQL edition."
  type        = string
  default     = "ENTERPRISE"
}

variable "cloud_sql_deletion_protection" {
  description = "Enable deletion protection for the Cloud SQL instance."
  type        = bool
  default     = true
}

variable "cloud_run_cpu" {
  description = "Cloud Run CPU limit."
  type        = string
  default     = "1"
}

variable "cloud_run_memory" {
  description = "Cloud Run memory limit."
  type        = string
  default     = "512Mi"
}

variable "cloud_run_min_instances" {
  description = "Cloud Run minimum instances."
  type        = number
  default     = 0
}

variable "cloud_run_max_instances" {
  description = "Cloud Run maximum instances."
  type        = number
  default     = 2
}

variable "allow_unauthenticated" {
  description = "Allow unauthenticated requests to the Cloud Run service."
  type        = bool
  default     = true
}

variable "cloud_run_deletion_protection" {
  description = "Enable deletion protection for the Cloud Run service (set false before decommissioning Cloud Run)."
  type        = bool
  default     = true
}

variable "ingress" {
  description = "Cloud Run ingress mode."
  type        = string
  default     = "INGRESS_TRAFFIC_ALL"
}

variable "cors_allow_origins" {
  description = "List of allowed CORS origins injected into the backend config."
  type        = list(string)
}

variable "celery_broker_url" {
  description = "Placeholder Celery broker URL required by backend settings (Redis infra is out of scope)."
  type        = string
  default     = "redis://placeholder.invalid:6379/0"
}

variable "celery_result_backend" {
  description = "Placeholder Celery result backend URL required by backend settings (Redis infra is out of scope)."
  type        = string
  default     = "redis://placeholder.invalid:6379/0"
}

variable "vm_zone" {
  description = "Compute Engine zone for VM runtime (required when runtime_platform=vm)."
  type        = string
  default     = null
  nullable    = true

  validation {
    condition     = var.runtime_platform != "vm" || (var.vm_zone != null && trimspace(var.vm_zone) != "")
    error_message = "vm_zone must be set when runtime_platform is vm."
  }
}

variable "vm_machine_type" {
  description = "Compute Engine machine type for the backend VM."
  type        = string
  default     = "e2-medium"
}

variable "vm_network" {
  description = "VPC network name for the backend VM."
  type        = string
  default     = "default"
}

variable "vm_subnetwork" {
  description = "Optional subnetwork for the backend VM (null uses default for the selected zone)."
  type        = string
  default     = null
  nullable    = true
}

variable "vm_boot_image" {
  description = "Boot image (or image family reference) for the backend VM."
  type        = string
  default     = "projects/debian-cloud/global/images/family/debian-12"
}

variable "vm_boot_disk_size_gb" {
  description = "Boot disk size for the backend VM."
  type        = number
  default     = 30
}

variable "vm_create_static_ip" {
  description = "Whether to reserve a static external IP for the backend VM."
  type        = bool
  default     = true
}

variable "vm_ssh_allowed_cidrs" {
  description = "CIDR blocks allowed to SSH to the VM. Defaults to [terraform_runner_cidr] when null."
  type        = list(string)
  default     = null
  nullable    = true
}

variable "vm_app_allowed_cidrs" {
  description = "CIDR blocks allowed to reach the backend app port. Defaults to [0.0.0.0/0] when null."
  type        = list(string)
  default     = null
  nullable    = true
}

variable "vm_app_port" {
  description = "Backend HTTP port on the VM."
  type        = number
  default     = 8000
}

variable "vm_additional_instance_tags" {
  description = "Additional network tags to attach to the backend VM."
  type        = list(string)
  default     = []
}

variable "vm_repo_ssh_url" {
  description = "Git SSH URL for the repository cloned onto the backend VM (required when runtime_platform=vm)."
  type        = string
  default     = null
  nullable    = true

  validation {
    condition = (
      var.runtime_platform != "vm" ||
      (var.vm_repo_ssh_url != null && trimspace(var.vm_repo_ssh_url) != "")
    )
    error_message = "vm_repo_ssh_url must be set when runtime_platform is vm."
  }
}

variable "vm_repo_branch" {
  description = "Git branch deployed on the backend VM."
  type        = string
  default     = "main"
}

variable "vm_github_deploy_key_secret_id" {
  description = "Secret Manager secret ID containing the private GitHub deploy key (required when runtime_platform=vm)."
  type        = string
  default     = null
  nullable    = true

  validation {
    condition = (
      var.runtime_platform != "vm" ||
      (var.vm_github_deploy_key_secret_id != null && trimspace(var.vm_github_deploy_key_secret_id) != "")
    )
    error_message = "vm_github_deploy_key_secret_id must be set when runtime_platform is vm."
  }
}

variable "vm_cloud_sql_proxy_version" {
  description = "Cloud SQL Auth Proxy version installed on the backend VM."
  type        = string
  default     = "2.18.2"
}

variable "vm_python_version" {
  description = "Python version installed via uv on the backend VM."
  type        = string
  default     = "3.14"
}

variable "vm_app_user" {
  description = "Linux user that owns the repo checkout and runs the backend service on the VM."
  type        = string
  default     = "clara"
}
