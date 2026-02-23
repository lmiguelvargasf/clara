variable "project_id" {
  description = "GCP project ID."
  type        = string
}

variable "service_account_id" {
  description = "Service account ID (not email)."
  type        = string
}

variable "service_account_display_name" {
  description = "Display name for the service account."
  type        = string
}

variable "project_roles" {
  description = "Project-level roles to grant to the service account."
  type        = set(string)
}
