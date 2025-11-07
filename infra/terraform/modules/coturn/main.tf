variable "public_subnets" {
  type = list(string)
}

variable "turn_secret" {
  type      = string
  sensitive = true
}

variable "allowed_ips" {
  type = list(string)
}

output "turn_uri" {
  value = "turn:coturn.verami.example:3478"
}

output "turn_admin_credentials" {
  value     = {
    username = "verami"
    password = var.turn_secret
  }
  sensitive = true
}
