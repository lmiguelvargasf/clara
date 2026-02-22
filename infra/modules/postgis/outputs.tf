output "extension_name" {
  description = "Name of the ensured PostgreSQL extension."
  value       = postgresql_extension.postgis.name
}
