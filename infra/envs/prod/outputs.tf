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

output "https_lb_ip" {
  description = "Global IP address for the optional HTTPS load balancer (null when disabled)."
  value       = try(google_compute_global_address.https_lb[0].address, null)
}

output "https_lb_certificate_status" {
  description = "Managed certificate resource name for the optional HTTPS load balancer (provider does not expose provisioning status on this resource)."
  value       = try(google_compute_managed_ssl_certificate.https_lb[0].name, null)
}

output "https_lb_url" {
  description = "Convenience HTTPS URL using the first configured HTTPS LB domain (null when disabled)."
  value = (
    var.https_lb_enabled && length(var.https_lb_domains) > 0
    ? "https://${var.https_lb_domains[0]}"
    : null
  )
}
