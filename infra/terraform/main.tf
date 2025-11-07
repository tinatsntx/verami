terraform {
  required_version = ">= 1.6.0"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.0"
    }
  }
}

provider "aws" {
  region = var.aws_region
}

module "network" {
  source = "./modules/network"

  vpc_cidr = var.vpc_cidr
}

module "postgres" {
  source          = "./modules/postgres"
  subnet_ids      = module.network.private_subnet_ids
  db_name         = "verami"
  master_username = var.db_username
  master_password = var.db_password
}

module "redis" {
  source     = "./modules/redis"
  subnet_ids = module.network.private_subnet_ids
}

module "coturn" {
  source = "./modules/coturn"

  public_subnets = length(var.public_subnets) > 0 ? var.public_subnets : module.network.public_subnet_ids
  turn_secret    = var.turn_secret
  allowed_ips    = var.turn_allowed_ips
}

output "turn" {
  value = {
    uri   = module.coturn.turn_uri
    admin = module.coturn.turn_admin_credentials.username
  }
  sensitive = true
}
