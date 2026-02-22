output "repository_id" {
  description = "Artifact Registry repository ID."
  value       = google_artifact_registry_repository.this.repository_id
}

output "repository_resource_id" {
  description = "Full Artifact Registry repository resource ID."
  value       = google_artifact_registry_repository.this.id
}

output "repository_path" {
  description = "Docker repository path prefix for images."
  value       = "${var.region}-docker.pkg.dev/${var.project_id}/${google_artifact_registry_repository.this.repository_id}"
}
