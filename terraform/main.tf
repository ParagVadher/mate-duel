data "aws_vpc" "default" {
  default = true
}

data "aws_ami" "ubuntu" {
  most_recent = true
  owners      = ["099720109477"] # Canonical

  filter {
    name   = "name"
    values = ["ubuntu/images/hvm-ssd-gp3/ubuntu-noble-24.04-amd64-server-*"]
  }

  filter {
    name   = "virtualization-type"
    values = ["hvm"]
  }
}

resource "aws_security_group" "mate_duel" {
  name        = "mate-duel-sg"
  description = "HTTP/HTTPS access for Mate Duel web and WebSocket server"
  vpc_id      = data.aws_vpc.default.id

  ingress {
    description = "HTTP"
    from_port   = 80
    to_port     = 80
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }

  ingress {
    description = "HTTPS"
    from_port   = 443
    to_port     = 443
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }

  dynamic "ingress" {
    for_each = var.ssh_allowed_cidr != "" ? [var.ssh_allowed_cidr] : []
    content {
      description = "SSH"
      from_port   = 22
      to_port     = 22
      protocol    = "tcp"
      cidr_blocks = [ingress.value]
    }
  }

  egress {
    description = "Allow all outbound"
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }

  tags = {
    Name = "mate-duel-sg"
  }
}

locals {
  caddy_site = var.domain_name != "" ? var.domain_name : ":80"
  client_env = var.domain_name != "" ? "Environment=CLIENT_ORIGIN=https://${var.domain_name}" : ""
}

resource "aws_instance" "app" {
  ami                         = data.aws_ami.ubuntu.id
  instance_type               = var.instance_type
  vpc_security_group_ids      = [aws_security_group.mate_duel.id]
  associate_public_ip_address = true
  key_name                    = var.key_name

  metadata_options {
    http_endpoint = "enabled"
    http_tokens   = "required" # Enforce IMDSv2
  }

  root_block_device {
    volume_type           = "gp3"
    volume_size           = var.root_volume_gb
    encrypted             = true
    delete_on_termination = true
  }

  user_data = <<-EOF
    #!/usr/bin/env bash
    set -euo pipefail
    exec > >(tee /var/log/mate-duel-bootstrap.log) 2>&1

    APP_DIR="/opt/mate-duel"

    # 1 GB swap file keeps npm build comfortable on a 1 GB micro instance.
    if [ ! -f /swapfile ]; then
      fallocate -l 1G /swapfile
      chmod 600 /swapfile
      mkswap /swapfile
      swapon /swapfile
      echo '/swapfile none swap sw 0 0' >> /etc/fstab
    fi

    export DEBIAN_FRONTEND=noninteractive
    apt-get update -y
    apt-get install -y curl git debian-keyring debian-archive-keyring apt-transport-https

    # Install Node.js 22 LTS
    curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
    apt-get install -y nodejs

    # Install Caddy (auto-HTTPS + WebSocket proxying)
    curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
    curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | tee /etc/apt/sources.list.d/caddy-stable.list
    apt-get update -y
    apt-get install -y caddy

    # Clone and build app
    git clone "${var.repo_url}" "$APP_DIR"
    chmod +x "$APP_DIR/deploy/auto-deploy.sh"
    chown -R ubuntu:ubuntu "$APP_DIR"
    su - ubuntu -c "cd $APP_DIR && npm ci && npm run build"

    # Allow ubuntu to restart only mate-duel during auto-deploy.
    echo 'ubuntu ALL=(root) NOPASSWD: /usr/bin/systemctl restart mate-duel' > /etc/sudoers.d/mate-duel-deploy
    chmod 440 /etc/sudoers.d/mate-duel-deploy

    # Configure systemd service
    cat <<'SERVICE' > /etc/systemd/system/mate-duel.service
    [Unit]
    Description=Mate Duel (M1 to M3) WebSocket Game Server
    After=network.target

    [Service]
    Type=simple
    User=ubuntu
    WorkingDirectory=/opt/mate-duel
    Environment=NODE_ENV=production
    Environment=PORT=3001
    ${local.client_env}
    ExecStart=/usr/bin/node server/index.js
    Restart=always
    RestartSec=3
    LimitNOFILE=65535
    NoNewPrivileges=true
    PrivateTmp=true

    [Install]
    WantedBy=multi-user.target
    SERVICE

    # Configure auto-deploy timer (polls GitHub main every 60s; zero SSH/secrets needed)
    cp "$APP_DIR/deploy/mate-duel-deploy.service" /etc/systemd/system/mate-duel-deploy.service
    cp "$APP_DIR/deploy/mate-duel-deploy.timer" /etc/systemd/system/mate-duel-deploy.timer

    # Configure Caddy reverse proxy
    cat <<'CADDY' > /etc/caddy/Caddyfile
    ${local.caddy_site} {
      encode gzip
      reverse_proxy 127.0.0.1:3001
    }
    CADDY

    systemctl daemon-reload
    systemctl enable --now mate-duel
    systemctl enable --now mate-duel-deploy.timer
    systemctl enable --now caddy
    systemctl restart mate-duel caddy
  EOF

  user_data_replace_on_change = true

  tags = {
    Name = "mate-duel-server"
  }
}
