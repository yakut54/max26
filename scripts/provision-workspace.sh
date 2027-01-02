#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
login="${1:-}"
[[ "$login" =~ ^[a-z0-9][a-z0-9_.-]{2,31}$ ]] || { echo 'Укажите логин пользователя.' >&2; exit 1; }
read -r MAX26_WORKSPACE MAX26_BROWSER_TOKEN < <(
  docker compose -f compose.prod.yaml exec -T app node scripts/server/provision.ts "$login"
)
[[ "$MAX26_WORKSPACE" =~ ^u-[a-f0-9]{20}$ && "$MAX26_BROWSER_TOKEN" =~ ^[a-f0-9]{64}$ ]] || exit 1
export MAX26_WORKSPACE MAX26_BROWSER_TOKEN
docker compose -p "max26-$MAX26_WORKSPACE" -f compose.workspace.yaml up -d --no-build
