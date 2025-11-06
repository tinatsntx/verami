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
