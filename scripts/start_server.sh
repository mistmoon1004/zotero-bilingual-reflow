#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

echo "====================================================="
echo "  Zotero Bilingual Reflow - One-Click Server (uv)"
echo "====================================================="

UV_BIN=""
if command -v uv >/dev/null 2>&1; then
  UV_BIN="$(command -v uv)"
elif [ -x ".uv/uv" ]; then
  UV_BIN=".uv/uv"
else
  echo "[1/4] Downloading portable uv runtime (no Python pre-install needed)..."
  mkdir -p .uv
  if curl -LsSf https://astral.sh/uv/install.sh | env UV_INSTALL_DIR="$(pwd)/.uv" UV_NO_MODIFY_PATH=1 sh; then
    [ -x ".uv/uv" ] && UV_BIN=".uv/uv"
  fi
fi

if [ -n "$UV_BIN" ]; then
  if [ ! -x ".venv/bin/python" ]; then
    echo "[2/4] Provisioning isolated Python 3.12 via uv..."
    "$UV_BIN" venv --python 3.12 .venv
  fi
  if [ ! -f ".venv/.deps_ok" ]; then
    echo "[3/4] Installing backend dependencies (Tsinghua mirror with PyPI fallback)..."
    "$UV_BIN" pip install --python .venv/bin/python -r server/requirements.txt --index-url https://pypi.tuna.tsinghua.edu.cn/simple \
      || "$UV_BIN" pip install --python .venv/bin/python -r server/requirements.txt
    echo "ok" > .venv/.deps_ok
  fi
  if ! command -v mineru >/dev/null 2>&1 && [ ! -x ".venv/bin/mineru" ]; then
    echo "[4/4] Installing MinerU CLI (first run may take a few minutes)..."
    "$UV_BIN" pip install --python .venv/bin/python "mineru[core]" --index-url https://pypi.tuna.tsinghua.edu.cn/simple \
      || "$UV_BIN" pip install --python .venv/bin/python mineru --index-url https://pypi.tuna.tsinghua.edu.cn/simple \
      || "$UV_BIN" pip install --python .venv/bin/python mineru
  fi
else
  echo "[INFO] uv unavailable; falling back to system python3..."
  [ -x ".venv/bin/python" ] || python3 -m venv .venv
  if [ ! -f ".venv/.deps_ok" ]; then
    .venv/bin/pip install -r server/requirements.txt -i https://pypi.tuna.tsinghua.edu.cn/simple \
      || .venv/bin/pip install -r server/requirements.txt
    echo "ok" > .venv/.deps_ok
  fi
  if ! command -v mineru >/dev/null 2>&1 && [ ! -x ".venv/bin/mineru" ]; then
    echo "[4/4] Installing MinerU CLI..."
    .venv/bin/pip install mineru -i https://pypi.tuna.tsinghua.edu.cn/simple || .venv/bin/pip install mineru
  fi
fi

[ -f "server/config.json" ] || cp server/config.example.json server/config.json

exec .venv/bin/python server/server.py
