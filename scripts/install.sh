#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

echo "====================================================="
echo "  Zotero Bilingual Reflow - Environment Setup"
echo "====================================================="

if [ ! -d ".venv" ]; then
  echo "[1/3] Creating virtual environment in .venv ..."
  python3 -m venv .venv
fi

echo "[2/3] Installing backend dependencies ..."
.venv/bin/python -m pip install --upgrade pip
.venv/bin/pip install -r server/requirements.txt

echo "[3/3] Creating default server/config.json if missing ..."
if [ ! -f "server/config.json" ]; then
  cp server/config.example.json server/config.json
fi

echo ""
echo "[DONE] Backend dependencies installed!"
echo "Make sure MinerU CLI is installed in this venv or available in PATH."
echo "Run ./scripts/start_server.sh to start the local backend."
