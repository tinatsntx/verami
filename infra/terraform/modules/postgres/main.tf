variable "subnet_ids" {
  type = list(string)
}

variable "db_name" {
  type = string
}

variable "master_username" {
  type = string
}

variable "master_password" {
  type      = string
  sensitive = true
}

output "endpoint" {
  value = "postgres.internal"
}
