resource "google_sql_database_instance" "this" {
  project          = var.project_id
  name             = var.instance_name
  region           = var.region
  database_version = var.database_version

  deletion_protection = var.deletion_protection

  settings {
    edition = var.edition
    tier    = var.tier

    ip_configuration {
      ipv4_enabled = true

      dynamic "authorized_networks" {
        for_each = var.authorized_networks
        content {
          name  = authorized_networks.value.name
          value = authorized_networks.value.value
        }
      }
    }
  }
}

resource "google_sql_database" "app" {
  project  = var.project_id
  name     = var.db_name
  instance = google_sql_database_instance.this.name
}

resource "google_sql_user" "app" {
  count = var.manage_db_users ? 1 : 0

  project  = var.project_id
  name     = var.db_user
  instance = google_sql_database_instance.this.name
  password = var.app_user_password

  lifecycle {
    precondition {
      condition     = var.app_user_password != null && trimspace(var.app_user_password) != ""
      error_message = "app_user_password must be provided when manage_db_users=true."
    }
  }
}

resource "google_sql_user" "postgres_admin" {
  count = var.manage_postgres_admin_password ? 1 : 0

  project  = var.project_id
  name     = var.postgres_admin_username
  instance = google_sql_database_instance.this.name
  password = var.postgres_admin_password

  lifecycle {
    precondition {
      condition = (
        var.postgres_admin_password != null &&
        trimspace(var.postgres_admin_password) != ""
      )
      error_message = "postgres_admin_password must be provided when manage_postgres_admin_password=true."
    }
  }
}
