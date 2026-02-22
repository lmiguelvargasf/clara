terraform {
  required_providers {
    postgresql = {
      source = "cyrilgdn/postgresql"
    }
  }
}

provider "postgresql" {
  host            = var.host
  port            = var.port
  database        = var.database
  username        = var.username
  password        = var.password
  sslmode         = var.sslmode
  connect_timeout = 15
}

resource "postgresql_extension" "postgis" {
  count = var.enabled ? 1 : 0

  name = "postgis"
}
