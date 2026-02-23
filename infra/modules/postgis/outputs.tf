output "extension_name" {
  description = "Name of the ensured PostgreSQL extension (null when disabled)."
  value       = try(postgresql_extension.postgis[0].name, null)
}
