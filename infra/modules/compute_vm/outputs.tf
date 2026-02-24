output "instance_name" {
  description = "Compute Engine instance name."
  value       = google_compute_instance.this.name
}

output "instance_self_link" {
  description = "Compute Engine instance self link."
  value       = google_compute_instance.this.self_link
}

output "instance_id" {
  description = "Compute Engine instance numeric ID (changes on replacement)."
  value       = google_compute_instance.this.instance_id
}

output "vm_tag" {
  description = "Primary network tag applied to the VM for firewall targeting."
  value       = local.vm_tag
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
  description = "Convenience public HTTP URL for the backend app on the VM (via reverse proxy on port 80)."
  value = (
    var.create_static_ip && var.app_public_ingress_enabled
    ? "http://${google_compute_address.this[0].address}"
    : null
  )
}
