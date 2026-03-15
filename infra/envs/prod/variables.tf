variable "bootstrap_mode" {
  description = "Bootstrap mode provisions only prerequisites (no DB users, PostGIS, or runtime service)."
  type        = bool
  default     = false
}

variable "project_id" {
  description = "Existing GCP project ID for production infrastructure."
  type        = string
}

variable "region" {
  description = "GCP region for Compute Engine and Cloud SQL."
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

variable "gemini_api_key_secret_id" {
  description = "Secret Manager secret ID for Gemini API key used by onboarding live websocket."
  type        = string
}

variable "resend_api_key_secret_id" {
  description = "Secret Manager secret ID for the Resend API key."
  type        = string
}

variable "stripe_secret_key_secret_id" {
  description = "Secret Manager secret ID for the Stripe secret key."
  type        = string
}

variable "stripe_webhook_secret_id" {
  description = "Secret Manager secret ID for the Stripe platform webhook signing secret."
  type        = string
}

variable "stripe_connect_webhook_secret_id" {
  description = "Secret Manager secret ID for the Stripe Connect webhook signing secret."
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

variable "cors_allow_origins" {
  description = "List of allowed CORS origins injected into the backend config."
  type        = list(string)
}

variable "frontend_base_url" {
  description = "Public frontend base URL used for backend-generated redirects."
  type        = string
}

variable "resend_from_email" {
  description = "Sender identity used for Resend booking emails."
  type        = string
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
  description = "Compute Engine zone for the backend VM."
  type        = string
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

variable "vm_enable_iap_ssh" {
  description = "Allow SSH via GCP IAP TCP forwarding so operator access is not tied to the current local public IP."
  type        = bool
  default     = true
}

variable "vm_app_allowed_cidrs" {
  description = "CIDR blocks allowed to reach the VM public HTTP endpoint (nginx on port 80). Defaults to [0.0.0.0/0] when null."
  type        = list(string)
  default     = null
  nullable    = true
}

variable "vm_app_public_ingress_enabled" {
  description = "Whether to expose the VM public HTTP endpoint (nginx on port 80) through a GCP firewall rule."
  type        = bool
  default     = true
}

variable "https_lb_enabled" {
  description = "Enable a global HTTPS load balancer in front of the VM for TLS termination."
  type        = bool
  default     = false
}

variable "https_lb_domains" {
  description = "Domain names for Google-managed SSL certificate when https_lb_enabled is true."
  type        = list(string)
  default     = []

  validation {
    condition = (
      !var.https_lb_enabled ||
      length(var.https_lb_domains) > 0
    )
    error_message = "https_lb_domains must contain at least one domain when https_lb_enabled is true."
  }
}

variable "https_lb_backend_instance_group_name" {
  description = "Optional existing unmanaged instance group name to keep attached to the HTTPS load balancer backend."
  type        = string
  default     = null
  nullable    = true
}

variable "vm_app_port" {
  description = "Internal backend app port on the VM (nginx proxies public HTTP traffic to this port)."
  type        = number
  default     = 8000
}

variable "vm_additional_instance_tags" {
  description = "Additional network tags to attach to the backend VM."
  type        = list(string)
  default     = []
}

variable "vm_repo_ssh_url" {
  description = "Git SSH URL for the repository cloned onto the backend VM."
  type        = string
}

variable "vm_repo_branch" {
  description = "Git branch deployed on the backend VM."
  type        = string
  default     = "main"
}

variable "vm_github_deploy_key_secret_id" {
  description = "Secret Manager secret ID containing the private GitHub deploy key."
  type        = string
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
