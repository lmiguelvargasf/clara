locals {
  required_apis = toset([
    "compute.googleapis.com",
    "iap.googleapis.com",
    "iam.googleapis.com",
    "secretmanager.googleapis.com",
    "sqladmin.googleapis.com",
    "storage.googleapis.com",
  ])

  service_slug = lower(replace(var.service_name, "_", "-"))
  name_prefix  = "${var.env}-${local.service_slug}"

  compute_vm_instance_name = substr("${local.name_prefix}-vm", 0, 63)
  cloud_sql_instance_name  = substr("${local.name_prefix}-db", 0, 98)
  cleaner_upload_bucket_name = substr(
    replace(lower("${var.project_id}-${local.name_prefix}-cleaner-uploads"), "_", "-"),
    0,
    63,
  )

  runtime_service_account_id = trimsuffix(
    substr(replace("${local.name_prefix}-run", "_", "-"), 0, 30),
    "-",
  )

  labels = {
    env       = var.env
    managedby = "terraform"
    service   = local.service_slug
  }

  https_lb_backend_source_ranges = [
    "130.211.0.0/22",
    "35.191.0.0/16",
  ]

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
    db_password            = var.db_password_secret_id
    db_admin_password      = var.db_admin_password_secret_id
    jwt_secret             = var.jwt_secret_id
    admin_session          = var.admin_session_secret_id
    gemini_api_key         = var.gemini_api_key_secret_id
    resend_api_key         = var.resend_api_key_secret_id
    stripe_secret_key      = var.stripe_secret_key_secret_id
    stripe_webhook         = var.stripe_webhook_secret_id
    stripe_connect_webhook = var.stripe_connect_webhook_secret_id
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

resource "google_storage_bucket" "cleaner_onboarding_uploads" {
  project                     = var.project_id
  name                        = local.cleaner_upload_bucket_name
  location                    = var.region
  storage_class               = "STANDARD"
  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"
  force_destroy               = false

  lifecycle_rule {
    condition {
      age = 30
    }
    action {
      type = "Delete"
    }
  }

  depends_on = [google_project_service.required]
}

resource "google_storage_bucket_iam_member" "cleaner_onboarding_runtime_access" {
  bucket = google_storage_bucket.cleaner_onboarding_uploads.name
  role   = "roles/storage.objectAdmin"
  member = "serviceAccount:${module.iam.service_account_email}"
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
  resend_api_key_secret_id = lookup(
    module.secrets.secret_ids,
    "resend_api_key",
    var.resend_api_key_secret_id,
  )
  stripe_secret_key_secret_id = lookup(
    module.secrets.secret_ids,
    "stripe_secret_key",
    var.stripe_secret_key_secret_id,
  )
  stripe_webhook_secret_id = lookup(
    module.secrets.secret_ids,
    "stripe_webhook",
    var.stripe_webhook_secret_id,
  )
  stripe_connect_webhook_secret_id = lookup(
    module.secrets.secret_ids,
    "stripe_connect_webhook",
    var.stripe_connect_webhook_secret_id,
  )
  cleaner_onboarding_upload_bucket = google_storage_bucket.cleaner_onboarding_uploads.name
  frontend_base_url                = var.frontend_base_url
  resend_from_email                = var.resend_from_email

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
    google_storage_bucket.cleaner_onboarding_uploads,
    google_storage_bucket_iam_member.cleaner_onboarding_runtime_access,
  ]
}

resource "google_compute_firewall" "https_lb_to_vm" {
  count = var.bootstrap_mode || !var.https_lb_enabled ? 0 : 1

  project = var.project_id
  name    = substr("${local.compute_vm_instance_name}-allow-lb", 0, 63)
  network = var.vm_network

  allow {
    protocol = "tcp"
    ports    = ["80"]
  }

  source_ranges = local.https_lb_backend_source_ranges
  target_tags   = [module.compute_vm[0].vm_tag]

  depends_on = [module.compute_vm]
}

resource "google_compute_instance_group" "https_lb_backend" {
  count = var.bootstrap_mode || !var.https_lb_enabled ? 0 : 1

  project = var.project_id
  zone    = var.vm_zone
  name = coalesce(
    var.https_lb_backend_instance_group_name,
    substr("${local.compute_vm_instance_name}-ig", 0, 63),
  )

  instances = [module.compute_vm[0].instance_self_link]

  named_port {
    name = "http"
    port = 80
  }

  depends_on = [module.compute_vm]
}

resource "google_compute_health_check" "https_lb_backend" {
  count = var.bootstrap_mode || !var.https_lb_enabled ? 0 : 1

  project = var.project_id
  name    = substr("${local.compute_vm_instance_name}-hc", 0, 63)

  http_health_check {
    request_path       = "/health"
    port_specification = "USE_SERVING_PORT"
  }
}

resource "google_compute_backend_service" "https_lb_backend" {
  count = var.bootstrap_mode || !var.https_lb_enabled ? 0 : 1

  project = var.project_id
  name    = substr("${local.compute_vm_instance_name}-be", 0, 63)

  protocol    = "HTTP"
  port_name   = "http"
  timeout_sec = 3600

  health_checks = [google_compute_health_check.https_lb_backend[0].self_link]

  backend {
    group = google_compute_instance_group.https_lb_backend[0].self_link
  }
}

resource "google_compute_url_map" "https_lb" {
  count = var.bootstrap_mode || !var.https_lb_enabled ? 0 : 1

  project         = var.project_id
  name            = substr("${local.compute_vm_instance_name}-urlmap", 0, 63)
  default_service = google_compute_backend_service.https_lb_backend[0].self_link
}

resource "google_compute_managed_ssl_certificate" "https_lb" {
  count = var.bootstrap_mode || !var.https_lb_enabled ? 0 : 1

  project = var.project_id
  name    = substr("${local.compute_vm_instance_name}-cert", 0, 63)

  managed {
    domains = var.https_lb_domains
  }
}

resource "google_compute_target_https_proxy" "https_lb" {
  count = var.bootstrap_mode || !var.https_lb_enabled ? 0 : 1

  project = var.project_id
  name    = substr("${local.compute_vm_instance_name}-https-proxy", 0, 63)

  url_map = google_compute_url_map.https_lb[0].self_link
  ssl_certificates = [
    google_compute_managed_ssl_certificate.https_lb[0].self_link,
  ]
}

resource "google_compute_url_map" "https_lb_http_redirect" {
  count = var.bootstrap_mode || !var.https_lb_enabled ? 0 : 1

  project = var.project_id
  name    = substr("${local.compute_vm_instance_name}-http-redirect", 0, 63)

  default_url_redirect {
    https_redirect = true
    strip_query    = false
  }
}

resource "google_compute_target_http_proxy" "https_lb_http_redirect" {
  count = var.bootstrap_mode || !var.https_lb_enabled ? 0 : 1

  project = var.project_id
  name    = substr("${local.compute_vm_instance_name}-http-proxy", 0, 63)
  url_map = google_compute_url_map.https_lb_http_redirect[0].self_link
}

resource "google_compute_global_address" "https_lb" {
  count = var.bootstrap_mode || !var.https_lb_enabled ? 0 : 1

  project = var.project_id
  name    = substr("${local.compute_vm_instance_name}-https-ip", 0, 63)
}

resource "google_compute_global_forwarding_rule" "https_lb_https" {
  count = var.bootstrap_mode || !var.https_lb_enabled ? 0 : 1

  project = var.project_id
  name    = substr("${local.compute_vm_instance_name}-https-fr", 0, 63)

  ip_address = google_compute_global_address.https_lb[0].address
  port_range = "443"
  target     = google_compute_target_https_proxy.https_lb[0].self_link
}

resource "google_compute_global_forwarding_rule" "https_lb_http" {
  count = var.bootstrap_mode || !var.https_lb_enabled ? 0 : 1

  project = var.project_id
  name    = substr("${local.compute_vm_instance_name}-http-fr", 0, 63)

  ip_address = google_compute_global_address.https_lb[0].address
  port_range = "80"
  target     = google_compute_target_http_proxy.https_lb_http_redirect[0].self_link
}
