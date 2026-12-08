#!/bin/zsh
set -euo pipefail

SCRIPT_DIR="${0:A:h}"
APP_ROOT="${SCRIPT_DIR:h}"
PORT="${REQUEST_CLIENT_PORT:-5173}"

if [[ -z "${REQUEST_CLIENT_SOURCE_DIR:-}" ]]; then
  echo "Set REQUEST_CLIENT_SOURCE_DIR to your YAML suite source directory." >&2
  exit 1
fi

cd "$APP_ROOT"

if [[ ! -d node_modules ]]; then
  npm install
fi

npm run dev -- --host 127.0.0.1 --port "$PORT" --open