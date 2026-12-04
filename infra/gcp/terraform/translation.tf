# Opt-in only: inspect live capacity/pricing and benchmark before enabling.
# Model files persist independently of replaceable Spot compute.
variable "translation_host_enabled" {
  description = "Create one isolated CPU-only Spot node for the private translation service. Off until budget and multilingual performance are verified."
  type        = bool
  default     = false
}

resource "google_container_node_pool" "translation" {
  count          = var.translation_host_enabled ? 1 : 0
  name           = "claritas-translation"
  project        = var.project_id
  location       = var.region
  cluster        = google_container_cluster.primary.name
  node_locations = [var.zone]
  node_count     = 1

  network_config {
    enable_private_nodes = true
  }

  node_config {
    machine_type    = "e2-medium"
    spot            = true
    disk_type       = "pd-standard"
    disk_size_gb    = 30
    service_account = "terraform-github-oidc@${var.project_id}.iam.gserviceaccount.com"
    oauth_scopes    = ["https://www.googleapis.com/auth/cloud-platform"]

    labels = {
      claritas-inference = "translation"
    }
    taint {
      key    = "dedicated"
      value  = "claritas-translation"
      effect = "NO_SCHEDULE"
    }
    metadata = {
      disable-legacy-endpoints = "true"
    }
    workload_metadata_config {
      mode = "GKE_METADATA"
    }
  }

  management {
    auto_repair  = true
    auto_upgrade = true
  }
  upgrade_settings {
    max_surge       = 0
    max_unavailable = 1
  }

  depends_on = [google_compute_router_nat.api_egress]
}
