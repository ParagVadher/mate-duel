#!/usr/bin/env bash
set -euo pipefail

# Automatically pulls origin/main and updates Mate Duel only when new commits arrive.
# Uses flock to prevent overlapping runs and restarts Node only when backend/deps change.

APP_DIR="${APP_DIR:-/opt/mate-duel}"
BRANCH="${BRANCH:-main}"
LOCK_FILE="/tmp/mate-duel-deploy.lock"

exec 9>"$LOCK_FILE"
flock -n 9 || exit 0

cd "$APP_DIR"

git fetch origin "$BRANCH" --quiet
LOCAL_SHA="$(git rev-parse HEAD)"
REMOTE_SHA="$(git rev-parse "origin/$BRANCH")"

if [ "$LOCAL_SHA" = "$REMOTE_SHA" ]; then
  exit 0
fi

echo "[$(date -u +%FT%TZ)] Deploying $LOCAL_SHA -> $REMOTE_SHA"
CHANGED_FILES="$(git diff --name-only "$LOCAL_SHA" "$REMOTE_SHA")"

git reset --hard "$REMOTE_SHA" --quiet

if echo "$CHANGED_FILES" | grep -qE '^package(-lock)?\.json$'; then
  echo "Dependencies changed, running npm ci..."
  npm ci
fi

if echo "$CHANGED_FILES" | grep -qE '^(client/|vite\.config\.js|package(-lock)?\.json)'; then
  echo "Client changed, rebuilding dist/..."
  npm run build
fi

if echo "$CHANGED_FILES" | grep -qE '^(server/|package(-lock)?\.json)'; then
  echo "Server changed, restarting mate-duel service..."
  sudo systemctl restart mate-duel
fi

echo "[$(date -u +%FT%TZ)] Deploy complete ($REMOTE_SHA)"
