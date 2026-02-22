output "runtime_platform" {
  description = "Selected backend runtime platform."
  value       = var.runtime_platform
}

output "cloud_run_url" {
  description = "Cloud Run service URL (null during bootstrap mode or when runtime_platform=vm)."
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
  description = "Runtime service account email (named for Cloud Run for backward compatibility)."
  value       = module.iam.service_account_email
}

output "vm_instance_name" {
  description = "Compute Engine VM instance name (null unless runtime_platform=vm)."
  value       = try(module.compute_vm[0].instance_name, null)
}

output "vm_zone" {
  description = "Compute Engine VM zone (null unless runtime_platform=vm)."
  value       = try(module.compute_vm[0].zone, null)
}

output "vm_public_ip" {
  description = "Compute Engine VM public IP (null unless runtime_platform=vm and static IP is enabled)."
  value       = try(module.compute_vm[0].public_ip, null)
}

output "vm_app_url" {
  description = "Convenience backend URL for VM deployments (HTTP on vm_app_port)."
  value       = try(module.compute_vm[0].app_url, null)
}
