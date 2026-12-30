#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Local HTTP Server for Zotero Bilingual Reflow
---------------------------------------------
Listens on http://127.0.0.1:8895 (configurable via config.json or CLI args).
Endpoints:
  GET  /health   -> {"ok": true, "service": "zotero-bilingual-reflow", ...}
  POST /convert  -> {"pdf_path": "...", "pages": "all", ...optional overrides...}
"""

import argparse
import json
import os
import platform
import shutil
import socket
import subprocess
import sys
import time
import traceback
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from typing import Optional

from renderer import find_mineru_exe

BASE_DIR = Path(__file__).parent.resolve()
if sys.stdout is None or sys.stderr is None:
    _log_fh = open(BASE_DIR / "server.log", "a", encoding="utf-8", buffering=1)
    sys.stdout = _log_fh
    sys.stderr = _log_fh

RENDERER = BASE_DIR / "renderer.py"
WORK_ROOT = BASE_DIR / "work"
WORK_ROOT.mkdir(parents=True, exist_ok=True)
CONFIG_PATH = BASE_DIR / "config.json"

DEFAULT_CONFIG = {
    "host": "127.0.0.1",
    "port": 8895,
    "mineru_path": "",
    "mineru_tier": "flash",
    "browser_path": "",
    "translator": "google",
    "llm_api_base": "https://api.deepseek.com/v1",
    "llm_api_key": "",
    "llm_model": "deepseek-chat",
    "target_lang": "zh-CN",
}


def load_config() -> dict:
    cfg = dict(DEFAULT_CONFIG)
    if CONFIG_PATH.exists():
        try:
            user_cfg = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
            if isinstance(user_cfg, dict):
                cfg.update(user_cfg)
        except Exception as e:
            print(f"[Server] Warning: failed to read {CONFIG_PATH}: {e}")
    # Environment variable overrides
    if os.environ.get("REFLOW_PORT"):
        cfg["port"] = int(os.environ["REFLOW_PORT"])
    if os.environ.get("MINERU_EXE"):
        cfg["mineru_path"] = os.environ["MINERU_EXE"]
    if os.environ.get("LLM_API_KEY"):
        cfg["llm_api_key"] = os.environ["LLM_API_KEY"]
    return cfg


def find_browser(explicit_path: str = "") -> Optional[Path]:
    if explicit_path:
        p = Path(explicit_path).expanduser()
        if p.exists():
            return p

    sys_name = platform.system()
    candidates = []
    if sys_name == "Windows":
        candidates = [
            Path(r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"),
            Path(r"C:\Program Files\Microsoft\Edge\Application\msedge.exe"),
            Path(r"C:\Program Files\Google\Chrome\Application\chrome.exe"),
            Path(r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe"),
        ]
    elif sys_name == "Darwin":
        candidates = [
            Path("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"),
            Path("/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"),
            Path("/Applications/Chromium.app/Contents/MacOS/Chromium"),
        ]
    else:
        for name in ("google-chrome", "chromium", "chromium-browser", "microsoft-edge"):
            found = shutil.which(name)
            if found:
                candidates.append(Path(found))

    for p in candidates:
        if p.exists():
            return p
    return None


def is_port_open(host: str, port: int, timeout: float = 0.6) -> bool:
    try:
        with socket.create_connection((host, port), timeout=timeout):
            return True
    except OSError:
        return False


def ensure_mineru_server(mineru_exe: Path):
    if is_port_open("127.0.0.1", 15980):
        return
    print("[Server] Starting local MinerU server (127.0.0.1:15980) ...")
    subprocess.run([str(mineru_exe), "server", "start"], encoding="utf-8", errors="replace")
    for _ in range(20):
        if is_port_open("127.0.0.1", 15980):
            print("[Server] MinerU server is ready.")
            return
        time.sleep(0.5)
    print("[Server] Warning: MinerU server port 15980 not responding yet.")


def export_html_to_pdf(html_path: Path, pdf_path: Path, browser_path: str = "") -> bool:
    browser = find_browser(browser_path)
    if not browser:
        print("[Server] No Edge/Chrome/Chromium found for headless PDF export.")
        return False
    file_url = html_path.resolve().as_uri()
    cmd = [
        str(browser),
        "--headless=new",
        "--disable-gpu",
        "--no-pdf-header-footer",
        f"--print-to-pdf={str(pdf_path.resolve())}",
        file_url,
    ]
    print(f"[Server] Exporting PDF via {browser.name} ...")
    subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=180)
    if pdf_path.exists() and pdf_path.stat().st_size > 1024:
        return True
    cmd[1] = "--headless"
    subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=180)
    return pdf_path.exists() and pdf_path.stat().st_size > 1024


def convert_pdf(pdf_path_str: str, options: dict, base_cfg: dict) -> dict:
    pdf_path = Path(pdf_path_str).resolve()
    if not pdf_path.exists():
        raise FileNotFoundError(f"PDF not found: {pdf_path}")

    # Merge config with per-request overrides from Zotero plugin Preferences
    cfg = dict(base_cfg)
    for key in (
        "mineru_path",
        "mineru_tier",
        "browser_path",
        "translator",
        "llm_api_base",
        "llm_api_key",
        "llm_model",
        "target_lang",
    ):
        val = options.get(key)
        if val is not None and str(val).strip() != "":
            cfg[key] = str(val).strip()

    pages = str(options.get("pages") or "all").strip() or "all"

    mineru_exe = find_mineru_exe(cfg.get("mineru_path", ""))
    if not mineru_exe:
        raise RuntimeError(
            "MinerU CLI not found. Please install MinerU or configure its path in Zotero Preferences / config.json."
        )

    out_dir = WORK_ROOT / pdf_path.stem
    out_dir.mkdir(parents=True, exist_ok=True)
    md_path = out_dir / f"{pdf_path.stem}.md"
    html_path = out_dir / f"{pdf_path.stem}_bilingual.html"
    out_pdf_path = out_dir / f"{pdf_path.stem}_bilingual.pdf"

    ensure_mineru_server(mineru_exe)

    tier = cfg.get("mineru_tier", "flash")
    print(f"[1/3] MinerU parsing (tier={tier}, pages={pages}): {pdf_path.name}")
    r1 = subprocess.run(
        [
            str(mineru_exe), "parse", str(pdf_path),
            "--tier", tier,
            "--pages", pages,
            "--no-marker",
            "-f", "markdown",
            "--wait", "600",
            "-o", str(md_path),
        ],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    if r1.returncode != 0 or not md_path.exists():
        raise RuntimeError(f"MinerU parse failed: {r1.stderr or r1.stdout}")

    print(f"[2/3] Rendering Bilingual Reflow HTML ({cfg.get('translator', 'google')}): {html_path.name}")
    render_cmd = [
        sys.executable,
        str(RENDERER),
        str(md_path),
        "--pdf", str(pdf_path),
        "-o", str(html_path),
        "--mineru", str(mineru_exe),
        "--translator", cfg.get("translator", "google"),
        "--llm-api-base", cfg.get("llm_api_base", ""),
        "--llm-api-key", cfg.get("llm_api_key", ""),
        "--llm-model", cfg.get("llm_model", "deepseek-chat"),
        "--target-lang", cfg.get("target_lang", "zh-CN"),
    ]
    r2 = subprocess.run(
        render_cmd,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    if r2.returncode != 0 or not html_path.exists():
        raise RuntimeError(f"HTML render failed: {r2.stderr or r2.stdout}")

    print(f"[3/3] Exporting PDF: {out_pdf_path.name}")
    ok_pdf = export_html_to_pdf(html_path, out_pdf_path, browser_path=cfg.get("browser_path", ""))
    if not ok_pdf:
        raise RuntimeError("Headless Edge/Chrome PDF export failed. Make sure Edge or Chrome is installed.")

    title_zh = ""
    meta_path = html_path.with_suffix(".meta.json")
    if meta_path.exists():
        try:
            meta = json.loads(meta_path.read_text(encoding="utf-8"))
            title_zh = (meta.get("title_zh") or "").strip()
        except Exception:
            title_zh = ""

    rename_to_zh = options.get("rename_to_zh", True)
    if rename_to_zh and title_zh:
        safe_name = "".join("_" if ch in '\\/:*?"<>|\r\n' else ch for ch in title_zh).strip(" ._")
        safe_name = safe_name[:80].strip(" ._")
        if safe_name:
            renamed_pdf = out_dir / f"{safe_name}.pdf"
            if renamed_pdf != out_pdf_path:
                if renamed_pdf.exists():
                    renamed_pdf.unlink()
                out_pdf_path.rename(renamed_pdf)
                out_pdf_path = renamed_pdf

    print(f"[DONE] Generated PDF: {out_pdf_path} ({out_pdf_path.stat().st_size:,} bytes)")
    return {
        "ok": True,
        "html_path": str(html_path),
        "pdf_path": str(out_pdf_path),
        "title_zh": title_zh,
    }


def make_handler(base_cfg: dict):
    class Handler(BaseHTTPRequestHandler):
        def _send_json(self, code: int, obj: dict):
            data = json.dumps(obj, ensure_ascii=False).encode("utf-8")
            self.send_response(code)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Access-Control-Allow-Origin", "*")
            self.end_headers()
            self.wfile.write(data)

        def do_OPTIONS(self):
            self.send_response(204)
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Content-Type")
            self.end_headers()

        def do_GET(self):
            if self.path == "/health":
                mineru_ok = find_mineru_exe(base_cfg.get("mineru_path", "")) is not None
                browser_ok = find_browser(base_cfg.get("browser_path", "")) is not None
                self._send_json(
                    200,
                    {
                        "ok": True,
                        "service": "zotero-bilingual-reflow",
                        "mineru_found": mineru_ok,
                        "browser_found": browser_ok,
                    },
                )
            else:
                self._send_json(404, {"ok": False, "error": "Not found"})

        def do_POST(self):
            if self.path != "/convert":
                self._send_json(404, {"ok": False, "error": "Not found"})
                return
            try:
                length = int(self.headers.get("Content-Length", "0"))
                body = json.loads(self.rfile.read(length).decode("utf-8"))
                pdf_path = body.get("pdf_path", "")
                result = convert_pdf(pdf_path, body, base_cfg)
                self._send_json(200, result)
            except Exception as e:
                traceback.print_exc()
                self._send_json(500, {"ok": False, "error": str(e)})

        def log_message(self, fmt, *args):
            print(f"[HTTP] {fmt % args}")

    return Handler


def main():
    cfg = load_config()
    parser = argparse.ArgumentParser(description="Zotero Bilingual Reflow local HTTP server")
    parser.add_argument("--host", default=cfg["host"])
    parser.add_argument("--port", type=int, default=cfg["port"])
    args = parser.parse_args()

    cfg["host"] = args.host
    cfg["port"] = args.port

    print("=====================================================")
    print("  Zotero Bilingual Reflow Server")
    print(f"  Listening on http://{cfg['host']}:{cfg['port']}")
    print("=====================================================")

    mineru_exe = find_mineru_exe(cfg.get("mineru_path", ""))
    if mineru_exe:
        ensure_mineru_server(mineru_exe)
    else:
        print("[Server] Warning: MinerU CLI not detected yet. Configure it in Preferences or PATH.")

    server = HTTPServer((cfg["host"], cfg["port"]), make_handler(cfg))
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nServer stopped.")


if __name__ == "__main__":
    main()
