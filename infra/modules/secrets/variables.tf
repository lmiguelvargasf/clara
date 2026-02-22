variable "project_id" {
  description = "GCP project ID."
  type        = string
}

variable "env" {
  description = "Environment label used in resource metadata."
  type        = string
}

variable "secret_ids" {
  description = "Map of logical secret keys to Secret Manager secret IDs."
  type        = map(string)
}

variable "labels" {
  description = "Additional labels to apply to secrets."
  type        = map(string)
  default     = {}
}
