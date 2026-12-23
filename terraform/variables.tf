variable "aws_region" {
  description = "AWS region to deploy the Mate Duel server into."
  type        = string
  default     = "us-east-1"
}

variable "instance_type" {
  description = "EC2 instance type (t3.micro or t2.micro for minimal / free-tier eligible)."
  type        = string
  default     = "t3.micro"
}

variable "repo_url" {
  description = "HTTPS clone URL for the Mate Duel GitHub repository."
  type        = string
  default     = "https://github.com/ParagVadher/mate-duel.git"
}

variable "domain_name" {
  description = "Optional domain name for automatic HTTPS via Caddy. Leave empty to serve on HTTP port 80."
  type        = string
  default     = ""
}

variable "ssh_allowed_cidr" {
  description = "Optional CIDR block (e.g. 1.2.3.4/32) allowed for SSH port 22. Leave empty to disable SSH ingress."
  type        = string
  default     = ""
}

variable "key_name" {
  description = "Optional existing EC2 key pair name for SSH access."
  type        = string
  default     = null
}

variable "root_volume_gb" {
  description = "Root EBS gp3 volume size in GB."
  type        = number
  default     = 20
}
