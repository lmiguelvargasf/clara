variable "bootstrap_mode" {
  description = "Bootstrap mode provisions only prerequisites (no DB users, PostGIS, or Cloud Run)."
  type        = bool
  default     = false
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
