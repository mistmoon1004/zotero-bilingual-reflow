#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

if [ -x ".venv/bin/python" ]; then
  exec .venv/bin/python server/server.py
else
  exec python3 server/server.py
fi
