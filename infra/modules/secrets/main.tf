resource "google_secret_manager_secret" "this" {
  for_each = var.secret_ids

  project   = var.project_id
  secret_id = each.value

  replication {
    auto {}
  }

  labels = merge(var.labels, {
    env    = var.env
    secret = replace(each.key, "_", "-")
  })
}
