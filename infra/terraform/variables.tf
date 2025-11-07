variable "aws_region" {
  description = "AWS region for Verami infra"
  type        = string
  default     = "us-east-1"
}

variable "vpc_cidr" {
  description = "CIDR for VPC"
  type        = string
  default     = "10.10.0.0/16"
}

variable "db_username" {
  description = "Postgres admin user"
  type        = string
}

variable "db_password" {
  description = "Postgres admin password"
  type        = string
  sensitive   = true
}

variable "turn_secret" {
  description = "Shared secret for TURN"
  type        = string
  sensitive   = true
}

variable "turn_allowed_ips" {
  description = "CIDR blocks allowed to access TURN"
  type        = list(string)
  default     = ["0.0.0.0/0"]
}

variable "public_subnets" {
  description = "Explicit list of public subnet IDs (optional override)"
  type        = list(string)
  default     = []
}
