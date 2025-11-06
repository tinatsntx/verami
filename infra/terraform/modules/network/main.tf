variable "vpc_cidr" {
  type = string
}

resource "aws_vpc" "this" {
  cidr_block = var.vpc_cidr
}

output "private_subnet_ids" {
  value = []
}

output "public_subnet_ids" {
  value = []
}
