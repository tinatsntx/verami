variable "subnet_ids" {
  type = list(string)
}

output "endpoint" {
  value = "redis.internal"
}
