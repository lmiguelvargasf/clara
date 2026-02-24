locals {
  required_apis = toset([
    "compute.googleapis.com",
    "iap.googleapis.com",
    "iam.googleapis.com",
    "secretmanager.googleapis.com",
    "sqladmin.googleapis.com",
  ])

  service_slug = lower(replace(var.service_name, "_", "-"))
  name_prefix  = "${var.env}-${local.service_slug}"

  compute_vm_instance_name = substr("${local.name_prefix}-vm", 0, 63)
  cloud_sql_instance_name  = substr("${local.name_prefix}-db", 0, 98)

  runtime_service_account_id = trimsuffix(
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
    db_password       = var.db_password_secret_id
    db_admin_password = var.db_admin_password_secret_id
    jwt_secret        = var.jwt_secret_id
    admin_session     = var.admin_session_secret_id
    gemini_api_key    = var.gemini_api_key_secret_id
  }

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
  service_account_id           = local.runtime_service_account_id
  service_account_display_name = "${upper(var.env)} ${var.service_name} Runtime"
  project_roles = toset([
    "roles/cloudsql.client",
    "roles/logging.logWriter",
    "roles/secretmanager.secretAccessor",
  ])

  depends_on = [google_project_service.required]
}

module "cloud_sql" {
  source = "../../modules/cloud_sql"

  project_id          = var.project_id
  region              = var.region
  instance_name       = local.cloud_sql_instance_name
  database_version    = var.cloud_sql_database_version
  edition             = var.cloud_sql_edition
  tier                = var.cloud_sql_tier
  deletion_protection = var.cloud_sql_deletion_protection
  db_name             = var.db_name
  db_user             = var.db_user
  manage_db_users     = !var.bootstrap_mode
  app_user_password   = var.bootstrap_mode ? null : data.google_secret_manager_secret_version.db_password[0].secret_data

  manage_postgres_admin_password = !var.bootstrap_mode
  postgres_admin_password        = var.bootstrap_mode ? null : data.google_secret_manager_secret_version.db_admin_password[0].secret_data

  authorized_networks = [{
    name  = "terraform-runner"
    value = var.terraform_runner_cidr
  }]

  depends_on = [google_project_service.required]
}

module "postgis" {
  source = "../../modules/postgis"

  enabled  = !var.bootstrap_mode
  host     = var.bootstrap_mode ? "127.0.0.1" : module.cloud_sql.public_ip_address
  port     = 5432
  database = var.bootstrap_mode ? "postgres" : module.cloud_sql.database_name
  username = (
    var.bootstrap_mode ? "postgres" : module.cloud_sql.postgres_admin_username
  )
  password = (
    var.bootstrap_mode ?
    "postgis-disabled-bootstrap" :
    data.google_secret_manager_secret_version.db_admin_password[0].secret_data
  )
}

module "compute_vm" {
  count  = var.bootstrap_mode ? 0 : 1
  source = "../../modules/compute_vm"

  project_id = var.project_id
  region     = var.region
  zone       = var.vm_zone

  instance_name              = local.compute_vm_instance_name
  machine_type               = var.vm_machine_type
  network                    = var.vm_network
  subnetwork                 = var.vm_subnetwork
  boot_image                 = var.vm_boot_image
  boot_disk_size_gb          = var.vm_boot_disk_size_gb
  create_static_ip           = var.vm_create_static_ip
  ssh_allowed_cidrs          = var.vm_ssh_allowed_cidrs == null ? [var.terraform_runner_cidr] : var.vm_ssh_allowed_cidrs
  enable_iap_ssh             = var.vm_enable_iap_ssh
  app_allowed_cidrs          = var.vm_app_allowed_cidrs == null ? ["0.0.0.0/0"] : var.vm_app_allowed_cidrs
  app_public_ingress_enabled = var.vm_app_public_ingress_enabled
  app_port                   = var.vm_app_port
  service_account_email      = module.iam.service_account_email
  labels                     = local.labels
  additional_instance_tags   = var.vm_additional_instance_tags

  repo_ssh_url                = var.vm_repo_ssh_url
  repo_branch                 = var.vm_repo_branch
  github_deploy_key_secret_id = var.vm_github_deploy_key_secret_id

  cloud_sql_connection_name = module.cloud_sql.instance_connection_name

  db_name                     = module.cloud_sql.database_name
  db_user                     = module.cloud_sql.db_user_name
  db_password_secret_id       = module.secrets.secret_ids["db_password"]
  db_admin_password_secret_id = module.secrets.secret_ids["db_admin_password"]
  jwt_secret_id               = module.secrets.secret_ids["jwt_secret"]
  admin_session_secret_id     = module.secrets.secret_ids["admin_session"]
  gemini_api_key_secret_id    = module.secrets.secret_ids["gemini_api_key"]

  cors_allow_origins_json = jsonencode(var.cors_allow_origins)
  celery_broker_url       = var.celery_broker_url
  celery_result_backend   = var.celery_result_backend

  cloud_sql_proxy_version = var.vm_cloud_sql_proxy_version
  python_version          = var.vm_python_version
  app_user                = var.vm_app_user

  depends_on = [
    google_project_service.required,
    module.cloud_sql,
    module.iam,
    module.postgis,
    module.secrets,
  ]
}
