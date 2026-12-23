#!/usr/bin/env bash
set -euo pipefail

# Bootstrap an Ubuntu 22.04/24.04 EC2 instance for Mate Duel.
# Usage: sudo bash deploy/setup-ec2.sh <github-repo-url>

REPO_URL="${1:?Usage: sudo bash deploy/setup-ec2.sh <github-repo-url>}"
APP_DIR="/opt/mate-duel"

# 1 GB swap file keeps builds safe on 1 GB micro instances.
if [ ! -f /swapfile ]; then
  fallocate -l 1G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

apt-get update -y
apt-get install -y curl git debian-keyring debian-archive-keyring apt-transport-https

# Install Node.js 22 LTS if missing.
if ! command -v node >/dev/null 2>&1; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi

# Install Caddy (automatic HTTPS + WebSocket proxying).
if ! command -v caddy >/dev/null 2>&1; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | tee /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -y
  apt-get install -y caddy
fi

if [ ! -d "$APP_DIR" ]; then
  git clone "$REPO_URL" "$APP_DIR"
else
  git -C "$APP_DIR" pull --ff-only
fi

chown -R ubuntu:ubuntu "$APP_DIR"
su - ubuntu -c "cd $APP_DIR && npm ci && npm run build"

chmod +x "$APP_DIR/deploy/auto-deploy.sh"

# Allow ubuntu to restart only the mate-duel service without a password prompt.
echo 'ubuntu ALL=(root) NOPASSWD: /usr/bin/systemctl restart mate-duel' > /etc/sudoers.d/mate-duel-deploy
chmod 440 /etc/sudoers.d/mate-duel-deploy

cp "$APP_DIR/deploy/mate-duel.service" /etc/systemd/system/mate-duel.service
cp "$APP_DIR/deploy/mate-duel-deploy.service" /etc/systemd/system/mate-duel-deploy.service
cp "$APP_DIR/deploy/mate-duel-deploy.timer" /etc/systemd/system/mate-duel-deploy.timer
cp "$APP_DIR/deploy/Caddyfile" /etc/caddy/Caddyfile

systemctl daemon-reload
systemctl enable --now mate-duel
systemctl enable --now mate-duel-deploy.timer
systemctl enable --now caddy
systemctl restart mate-duel caddy

echo "Deployed! Check status with: systemctl status mate-duel mate-duel-deploy.timer caddy"
