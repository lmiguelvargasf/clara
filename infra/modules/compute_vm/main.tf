locals {
  vm_tag                  = "${var.instance_name}-vm"
  public_http_port        = 80
  iap_tcp_forwarding_cidr = "35.235.240.0/20"
  ssh_source_ranges = distinct(concat(
    var.ssh_allowed_cidrs,
    var.enable_iap_ssh ? [local.iap_tcp_forwarding_cidr] : [],
  ))

  startup_script = templatefile("${path.module}/templates/startup.sh.tftpl", {
    app_port                         = tostring(var.app_port)
    app_user                         = var.app_user
    celery_broker_url                = var.celery_broker_url
    celery_result_backend            = var.celery_result_backend
    cloud_sql_connection_name        = var.cloud_sql_connection_name
    cloud_sql_proxy_version          = var.cloud_sql_proxy_version
    db_name                          = var.db_name
    db_password_secret_id            = var.db_password_secret_id
    db_admin_password_secret_id      = var.db_admin_password_secret_id
    db_user                          = var.db_user
    github_deploy_key_secret_id      = var.github_deploy_key_secret_id
    jwt_secret_id                    = var.jwt_secret_id
    admin_session_secret_id          = var.admin_session_secret_id
    gemini_api_key_secret_id         = var.gemini_api_key_secret_id
    resend_api_key_secret_id         = var.resend_api_key_secret_id
    stripe_secret_key_secret_id      = var.stripe_secret_key_secret_id
    stripe_webhook_secret_id         = var.stripe_webhook_secret_id
    stripe_connect_webhook_secret_id = var.stripe_connect_webhook_secret_id
    cleaner_onboarding_upload_bucket = var.cleaner_onboarding_upload_bucket
    frontend_base_url                = var.frontend_base_url
    resend_from_email                = var.resend_from_email
    project_id                       = var.project_id
    python_version                   = var.python_version
    repo_branch                      = var.repo_branch
    repo_ssh_url                     = var.repo_ssh_url
    cors_allow_origins_json_b64      = base64encode(var.cors_allow_origins_json)
  })
}

resource "google_compute_address" "this" {
  count = var.create_static_ip ? 1 : 0

  project = var.project_id
  name    = "${var.instance_name}-ip"
  region  = var.region
}

resource "google_compute_firewall" "ssh" {
  project = var.project_id
  name    = substr("${var.instance_name}-allow-ssh", 0, 63)
  network = var.network

  allow {
    protocol = "tcp"
    ports    = ["22"]
  }

  source_ranges = local.ssh_source_ranges
  target_tags   = [local.vm_tag]
}

resource "google_compute_firewall" "app" {
  count = var.app_public_ingress_enabled ? 1 : 0

  project = var.project_id
  name    = substr("${var.instance_name}-allow-app", 0, 63)
  network = var.network

  allow {
    protocol = "tcp"
    ports    = [tostring(local.public_http_port)]
  }

  source_ranges = var.app_allowed_cidrs
  target_tags   = [local.vm_tag]
}

resource "google_compute_instance" "this" {
  project      = var.project_id
  zone         = var.zone
  name         = var.instance_name
  machine_type = var.machine_type

  allow_stopping_for_update = true
  can_ip_forward            = false

  tags   = distinct(concat([local.vm_tag], var.additional_instance_tags))
  labels = var.labels

  boot_disk {
    initialize_params {
      image = var.boot_image
      size  = var.boot_disk_size_gb
      type  = "pd-balanced"
    }
    auto_delete = true
  }

  network_interface {
    network    = var.network
    subnetwork = var.subnetwork

    dynamic "access_config" {
      for_each = var.create_static_ip ? [1] : []
      content {
        nat_ip = google_compute_address.this[0].address
      }
    }
  }

  service_account {
    email  = var.service_account_email
    scopes = ["https://www.googleapis.com/auth/cloud-platform"]
  }

  metadata_startup_script = local.startup_script

  lifecycle {
    ignore_changes = [
      boot_disk[0].initialize_params[0].image,
      metadata_startup_script,
    ]
  }

  depends_on = [
    google_compute_firewall.ssh,
    google_compute_firewall.app,
  ]
}
