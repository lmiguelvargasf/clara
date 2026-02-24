output "cloud_sql_connection_name" {
  description = "Cloud SQL instance connection name."
  value       = module.cloud_sql.instance_connection_name
}

output "runtime_service_account_email" {
  description = "Runtime service account email used by the backend VM."
  value       = module.iam.service_account_email
}

output "vm_instance_name" {
  description = "Compute Engine VM instance name (null during bootstrap mode)."
  value       = try(module.compute_vm[0].instance_name, null)
}

output "vm_zone" {
  description = "Compute Engine VM zone (null during bootstrap mode)."
  value       = try(module.compute_vm[0].zone, null)
}

output "vm_public_ip" {
  description = "Compute Engine VM public IP (null during bootstrap mode or when static IP is disabled)."
  value       = try(module.compute_vm[0].public_ip, null)
}

output "vm_app_url" {
  description = "Convenience backend URL for VM deployments (public HTTP via VM reverse proxy on port 80)."
  value       = try(module.compute_vm[0].app_url, null)
}
