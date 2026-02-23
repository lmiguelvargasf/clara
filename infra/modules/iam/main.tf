moved {
  from = google_service_account.cloud_run
  to   = google_service_account.runtime
}

moved {
  from = google_project_iam_member.cloud_run
  to   = google_project_iam_member.runtime
}

resource "google_service_account" "runtime" {
  project      = var.project_id
  account_id   = var.service_account_id
  display_name = var.service_account_display_name
}

resource "google_project_iam_member" "runtime" {
  for_each = var.project_roles

  project = var.project_id
  role    = each.value
  member  = "serviceAccount:${google_service_account.runtime.email}"
}
