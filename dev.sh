#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if ! command -v node >/dev/null 2>&1; then
  echo "Error: Node.js (>=22.12.0 <23) is required to run Videlity dev tools, but 'node' was not found in PATH." >&2
  exit 1
fi

exec node "$ROOT_DIR/scripts/dev-ctl.mjs" "$@"
