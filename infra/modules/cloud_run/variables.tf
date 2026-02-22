variable "project_id" {
  description = "GCP project ID."
  type        = string
}

variable "region" {
  description = "Cloud Run region."
  type        = string
}

variable "service_name" {
  description = "Cloud Run service name."
  type        = string
}

variable "service_account_email" {
  description = "Service account email used by Cloud Run."
  type        = string
}

variable "container_image" {
  description = "Full container image reference to deploy."
  type        = string
}

variable "cloud_sql_connection_name" {
  description = "Cloud SQL connection name to mount via Cloud Run integration."
  type        = string
}

variable "ingress" {
  description = "Cloud Run ingress setting."
  type        = string
}

variable "allow_unauthenticated" {
  description = "Whether to allow unauthenticated invocations."
  type        = bool
}

variable "cpu" {
  description = "Cloud Run CPU limit (for example, 1 or 2)."
  type        = string
}

variable "memory" {
  description = "Cloud Run memory limit (for example, 512Mi)."
  type        = string
}

variable "min_instances" {
  description = "Cloud Run minimum instances."
  type        = number
}

variable "max_instances" {
  description = "Cloud Run maximum instances."
  type        = number
}

variable "container_port" {
  description = "Container port declared for Cloud Run."
  type        = number
  default     = 8080
}

variable "env_vars" {
  description = "Plaintext environment variables."
  type        = map(string)
  default     = {}
}

variable "secret_env_vars" {
  description = "Secret-backed environment variables (name => Secret Manager secret ID)."
  type        = map(string)
  default     = {}
}

variable "labels" {
  description = "Labels applied to the Cloud Run service."
  type        = map(string)
  default     = {}
}

variable "deletion_protection" {
  description = "Whether to enable Cloud Run deletion protection."
  type        = bool
  default     = true
}
