output "instance_name" {
  description = "Compute Engine instance name."
  value       = google_compute_instance.this.name
}

output "zone" {
  description = "Compute Engine instance zone."
  value       = google_compute_instance.this.zone
}

output "public_ip" {
  description = "Public IP address of the VM (null if no external IP is attached)."
  value       = var.create_static_ip ? google_compute_address.this[0].address : null
}

output "app_url" {
  description = "Convenience HTTP URL for the backend app on the VM."
  value       = var.create_static_ip ? "http://${google_compute_address.this[0].address}:${var.app_port}" : null
}
