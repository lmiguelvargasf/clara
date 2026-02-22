locals {
  primary_ip_candidates = [
    for address in google_sql_database_instance.this.ip_address : address.ip_address
    if address.type == "PRIMARY"
  ]
}

output "instance_name" {
  description = "Cloud SQL instance name."
  value       = google_sql_database_instance.this.name
}

output "instance_connection_name" {
  description = "Cloud SQL connection name (project:region:instance)."
  value       = google_sql_database_instance.this.connection_name
}

output "database_name" {
  description = "Application database name."
  value       = google_sql_database.app.name
}

output "public_ip_address" {
  description = "Primary public IPv4 address for the Cloud SQL instance."
  value       = try(one(local.primary_ip_candidates), null)
}

output "db_user_name" {
  description = "Application database user name."
  value       = var.db_user
}

output "postgres_admin_username" {
  description = "Postgres admin username used for extension automation."
  value       = coalesce(try(google_sql_user.postgres_admin[0].name, null), var.postgres_admin_username)
}
