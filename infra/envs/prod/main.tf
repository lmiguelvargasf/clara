locals {
  required_apis = toset([
    "artifactregistry.googleapis.com",
    "iam.googleapis.com",
    "run.googleapis.com",
    "secretmanager.googleapis.com",
    "sqladmin.googleapis.com",
  ])

  service_slug = lower(replace(var.service_name, "_", "-"))
  name_prefix  = "${var.env}-${local.service_slug}"

  cloud_run_service_name = substr("${local.name_prefix}-api", 0, 63)
  cloud_sql_instance_name = substr("${local.name_prefix}-db", 0, 98)

  cloud_run_service_account_id = trimsuffix(
    substr(replace("${local.name_prefix}-run", "_", "-"), 0, 30),
    "-",
  )

  labels = {
    env       = var.env
    managedby = "terraform"
    service   = local.service_slug
  }
}

resource "google_project_service" "required" {
  for_each = local.required_apis

  project = var.project_id
  service = each.value

  disable_on_destroy         = false
  disable_dependent_services = false
}

module "secrets" {
  source = "../../modules/secrets"

  project_id = var.project_id
  env        = var.env
  labels     = local.labels
  secret_ids = {
    db_password        = var.db_password_secret_id
    db_admin_password  = var.db_admin_password_secret_id
    jwt_secret         = var.jwt_secret_id
    admin_session      = var.admin_session_secret_id
  }

  depends_on = [google_project_service.required]
}

module "artifact_registry" {
  source = "../../modules/artifact_registry"

  project_id     = var.project_id
  region         = var.region
  repository_id  = var.artifact_registry_repository_id
  labels         = local.labels
  description    = "${local.name_prefix} backend images"

  depends_on = [google_project_service.required]
}

data "google_secret_manager_secret_version" "db_password" {
  count = var.bootstrap_mode ? 0 : 1

  secret  = module.secrets.secret_resource_ids["db_password"]
  version = "latest"
}

data "google_secret_manager_secret_version" "db_admin_password" {
  count = var.bootstrap_mode ? 0 : 1

  secret  = module.secrets.secret_resource_ids["db_admin_password"]
  version = "latest"
}

module "iam" {
  source = "../../modules/iam"

  project_id                   = var.project_id
  service_account_id           = local.cloud_run_service_account_id
  service_account_display_name = "${upper(var.env)} ${var.service_name} Cloud Run"
  project_roles = toset([
    "roles/artifactregistry.reader",
    "roles/cloudsql.client",
    "roles/secretmanager.secretAccessor",
  ])

  depends_on = [google_project_service.required]
}

module "cloud_sql" {
  source = "../../modules/cloud_sql"

  project_id           = var.project_id
  region               = var.region
  instance_name        = local.cloud_sql_instance_name
  database_version     = var.cloud_sql_database_version
  tier                 = var.cloud_sql_tier
  deletion_protection  = var.cloud_sql_deletion_protection
  db_name              = var.db_name
  db_user              = var.db_user
  manage_db_users      = !var.bootstrap_mode
  app_user_password    = var.bootstrap_mode ? null : data.google_secret_manager_secret_version.db_password[0].secret_data

  manage_postgres_admin_password = !var.bootstrap_mode
  postgres_admin_password        = var.bootstrap_mode ? null : data.google_secret_manager_secret_version.db_admin_password[0].secret_data

  authorized_networks = [{
    name  = "terraform-runner"
    value = var.terraform_runner_cidr
  }]

  depends_on = [google_project_service.required]
}

module "postgis" {
  count  = var.bootstrap_mode ? 0 : 1
  source = "../../modules/postgis"

  host     = module.cloud_sql.public_ip_address
  port     = 5432
  database = module.cloud_sql.database_name
  username = module.cloud_sql.postgres_admin_username
  password = data.google_secret_manager_secret_version.db_admin_password[0].secret_data

  depends_on = [module.cloud_sql]
}

module "cloud_run" {
  count  = var.bootstrap_mode ? 0 : 1
  source = "../../modules/cloud_run"

  project_id               = var.project_id
  region                   = var.region
  service_name             = local.cloud_run_service_name
  service_account_email    = module.iam.service_account_email
  container_image          = var.container_image
  cloud_sql_connection_name = module.cloud_sql.instance_connection_name
  ingress                  = var.ingress
  allow_unauthenticated    = var.allow_unauthenticated
  cpu                      = var.cloud_run_cpu
  memory                   = var.cloud_run_memory
  min_instances            = var.cloud_run_min_instances
  max_instances            = var.cloud_run_max_instances
  labels                   = local.labels

  env_vars = {
    CELERY_BROKER_URL    = var.celery_broker_url
    CELERY_RESULT_BACKEND = var.celery_result_backend
    CORS_ALLOW_ORIGINS   = jsonencode(var.cors_allow_origins)
    POSTGRES_DB          = module.cloud_sql.database_name
    POSTGRES_HOST        = "/cloudsql/${module.cloud_sql.instance_connection_name}"
    POSTGRES_PORT        = "5432"
    POSTGRES_USER        = module.cloud_sql.db_user_name
  }

  secret_env_vars = {
    ADMIN_SESSION_SECRET = module.secrets.secret_ids["admin_session"]
    JWT_SECRET           = module.secrets.secret_ids["jwt_secret"]
    POSTGRES_PASSWORD    = module.secrets.secret_ids["db_password"]
  }

  depends_on = [
    google_project_service.required,
    module.cloud_sql,
    module.iam,
    module.secrets,
  ]
}
