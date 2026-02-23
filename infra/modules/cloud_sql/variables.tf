variable "project_id" {
  description = "GCP project ID."
  type        = string
}

variable "region" {
  description = "Cloud SQL region."
  type        = string
}

variable "instance_name" {
  description = "Cloud SQL instance name."
  type        = string
}

variable "database_version" {
  description = "Cloud SQL database version (e.g. POSTGRES_16)."
  type        = string
}

variable "edition" {
  description = "Cloud SQL edition (for example, ENTERPRISE or ENTERPRISE_PLUS)."
  type        = string
  default     = "ENTERPRISE"
}

variable "tier" {
  description = "Cloud SQL machine tier."
  type        = string
}

variable "deletion_protection" {
  description = "Enable deletion protection on the Cloud SQL instance."
  type        = bool
  default     = true
}

variable "authorized_networks" {
  description = "Authorized public networks for SQL access (used by Terraform PostgreSQL provider)."
  type = list(object({
    name  = string
    value = string
  }))
  default = []
}

variable "db_name" {
  description = "Application database name."
  type        = string
}

variable "db_user" {
  description = "Application database user name."
  type        = string
}

variable "manage_db_users" {
  description = "Whether to create/update the application database user."
  type        = bool
  default     = true
}

variable "app_user_password" {
  description = "Application database user password."
  type        = string
  default     = null
  sensitive   = true
  nullable    = true
}

variable "manage_postgres_admin_password" {
  description = "Whether to set the built-in postgres admin user password."
  type        = bool
  default     = true
}

variable "postgres_admin_username" {
  description = "Cloud SQL admin username used for extension automation."
  type        = string
  default     = "postgres"
}

variable "postgres_admin_password" {
  description = "Password for the postgres admin user."
  type        = string
  default     = null
  sensitive   = true
  nullable    = true
}
