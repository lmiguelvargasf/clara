output "service_account_email" {
  description = "Runtime service account email."
  value       = google_service_account.runtime.email
}

output "service_account_name" {
  description = "Runtime service account resource name."
  value       = google_service_account.runtime.name
}
