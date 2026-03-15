variable "project_id" {
  description = "GCP project ID."
  type        = string
}

variable "region" {
  description = "Compute Engine region for regional resources (for example, static IP)."
  type        = string
}

variable "zone" {
  description = "Compute Engine zone for the VM."
  type        = string
}

variable "instance_name" {
  description = "Compute Engine VM instance name."
  type        = string
}

variable "machine_type" {
  description = "Compute Engine machine type."
  type        = string
}

variable "network" {
  description = "VPC network name for the VM network interface and firewall rules."
  type        = string
  default     = "default"
}

variable "subnetwork" {
  description = "Optional subnetwork self link or name."
  type        = string
  default     = null
  nullable    = true
}

variable "boot_image" {
  description = "Boot disk image or family reference."
  type        = string
  default     = "projects/debian-cloud/global/images/family/debian-12"
}

variable "boot_disk_size_gb" {
  description = "Boot disk size in GB."
  type        = number
  default     = 30
}

variable "create_static_ip" {
  description = "Whether to reserve and attach a static external IP address."
  type        = bool
  default     = true
}

variable "ssh_allowed_cidrs" {
  description = "CIDR blocks allowed to SSH to the VM."
  type        = list(string)
}

variable "enable_iap_ssh" {
  description = "Allow SSH from GCP IAP TCP forwarding IP range (35.235.240.0/20)."
  type        = bool
  default     = true
}

variable "app_allowed_cidrs" {
  description = "CIDR blocks allowed to reach the public HTTP endpoint (reverse proxy on port 80)."
  type        = list(string)
}

variable "app_public_ingress_enabled" {
  description = "Whether to create a public ingress firewall rule for the public HTTP endpoint (port 80)."
  type        = bool
  default     = true
}

variable "app_port" {
  description = "Backend HTTP port on the VM."
  type        = number
  default     = 8000
}

variable "service_account_email" {
  description = "Service account attached to the VM."
  type        = string
}

variable "labels" {
  description = "Labels applied to VM resources."
  type        = map(string)
  default     = {}
}

variable "additional_instance_tags" {
  description = "Additional network tags for the VM instance."
  type        = list(string)
  default     = []
}

variable "repo_ssh_url" {
  description = "Git SSH URL for the private GitHub repository."
  type        = string
}

variable "repo_branch" {
  description = "Git branch to deploy on the VM."
  type        = string
}

variable "github_deploy_key_secret_id" {
  description = "Secret Manager secret ID containing the private GitHub deploy key."
  type        = string
}

variable "cloud_sql_connection_name" {
  description = "Cloud SQL instance connection name used by Cloud SQL Auth Proxy."
  type        = string
}

variable "db_name" {
  description = "Backend database name."
  type        = string
}

variable "db_user" {
  description = "Database user for the backend process on the VM."
  type        = string
}

variable "db_password_secret_id" {
  description = "Secret Manager secret ID for the backend database password used on the VM."
  type        = string
}

variable "db_admin_password_secret_id" {
  description = "Secret Manager secret ID for the postgres admin password used for migrations on the VM."
  type        = string
}

variable "jwt_secret_id" {
  description = "Secret Manager secret ID for JWT signing."
  type        = string
}

variable "admin_session_secret_id" {
  description = "Secret Manager secret ID for the admin session secret."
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

variable "cleaner_onboarding_upload_bucket" {
  description = "Private GCS bucket name used for cleaner onboarding uploads."
  type        = string
}

variable "frontend_base_url" {
  description = "Public frontend base URL used for backend-generated redirects."
  type        = string
}

variable "resend_from_email" {
  description = "Sender identity used for Resend booking emails."
  type        = string
}

variable "cors_allow_origins_json" {
  description = "JSON-encoded CORS origins list for the backend env file."
  type        = string
}

variable "celery_broker_url" {
  description = "Celery broker URL placeholder or real value."
  type        = string
}

variable "celery_result_backend" {
  description = "Celery result backend URL placeholder or real value."
  type        = string
}

variable "cloud_sql_proxy_version" {
  description = "Cloud SQL Auth Proxy version to install on the VM."
  type        = string
  default     = "2.18.2"
}

variable "python_version" {
  description = "Python version for uv-managed runtime installation."
  type        = string
  default     = "3.14"
}

variable "app_user" {
  description = "Linux user that owns the app checkout and runs services."
  type        = string
  default     = "clara"
}
