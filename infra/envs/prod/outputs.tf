output "cloud_run_url" {
  description = "Cloud Run service URL (null during bootstrap mode)."
  value       = try(module.cloud_run[0].url, null)
}

output "cloud_sql_connection_name" {
  description = "Cloud SQL instance connection name."
  value       = module.cloud_sql.instance_connection_name
}

output "artifact_registry_repository_path" {
  description = "Artifact Registry Docker repository path."
  value       = module.artifact_registry.repository_path
}

output "cloud_run_service_account_email" {
  description = "Cloud Run service account email."
  value       = module.iam.service_account_email
}
