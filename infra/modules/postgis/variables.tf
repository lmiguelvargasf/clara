variable "enabled" {
  description = "Whether to manage the PostGIS extension."
  type        = bool
  default     = true
}

variable "host" {
  description = "Cloud SQL public IP address."
  type        = string
}

variable "port" {
  description = "PostgreSQL port."
  type        = number
  default     = 5432
}

variable "database" {
  description = "Target database for the PostGIS extension."
  type        = string
}

variable "username" {
  description = "Database username used to create the extension."
  type        = string
}

variable "password" {
  description = "Database password used to create the extension."
  type        = string
  sensitive   = true
}

variable "sslmode" {
  description = "PostgreSQL SSL mode."
  type        = string
  default     = "require"
}
