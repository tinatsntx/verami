# Verami Infra Terraform

Sprint 0 provides Terraform scaffolding for the core dependencies:

- **PostgreSQL**: primary relational store for API services.
- **Redis**: shared cache + BullMQ backing store.
- **Coturn**: STUN/TURN infrastructure for realtime audio/video.

## Usage

1. Create a `terraform.tfvars` file with secrets:

```hcl
aws_region     = "us-east-1"
db_username    = "verami"
db_password    = "super-secret"
turn_secret    = "another-secret" # shared with packages/api + packages/rtc
turn_allowed_ips = ["0.0.0.0/0"]
```

2. Initialize and plan:

```bash
cd infra/terraform
terraform init
terraform plan
```

The module stubs can be swapped with cloud-specific implementations in later sprints.

> TURN output: `turn.uri` and `turn.admin` are exposed as Terraform outputs so ops can rotate the static secret and update Verami services without ssh'ing into the host.
