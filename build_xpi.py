#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Package zotero-plugin/ into dist/*.xpi and local backend into dist/local-server.zip."""

import json
import zipfile
from pathlib import Path

ROOT = Path(__file__).parent.resolve()
PLUGIN_DIR = ROOT / "zotero-plugin"
DIST_DIR = ROOT / "dist"


def build_xpi() -> Path:
    manifest = json.loads((PLUGIN_DIR / "manifest.json").read_text(encoding="utf-8"))
    version = manifest.get("version", "1.0.0")
    DIST_DIR.mkdir(parents=True, exist_ok=True)
    xpi_path = DIST_DIR / f"zotero-bilingual-reflow-v{version}.xpi"

    with zipfile.ZipFile(xpi_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for file_path in sorted(PLUGIN_DIR.rglob("*")):
            if file_path.is_file():
                rel = file_path.relative_to(PLUGIN_DIR).as_posix()
                zf.write(file_path, arcname=rel)
                print(f"  + {rel}")

    print(f"Built XPI: {xpi_path} ({xpi_path.stat().st_size:,} bytes)")
    return xpi_path


def build_local_server_zip() -> Path:
    DIST_DIR.mkdir(parents=True, exist_ok=True)
    zip_path = DIST_DIR / "local-server.zip"
    include_files = [
        "server/server.py",
        "server/renderer.py",
        "server/requirements.txt",
        "server/config.example.json",
        "scripts/start_server.bat",
        "scripts/start_server.sh",
        "scripts/install.bat",
        "scripts/install.sh",
    ]
    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for rel in include_files:
            fp = ROOT / rel
            if fp.exists():
                if fp.suffix.lower() == ".bat":
                    raw = fp.read_bytes().replace(b"\r\n", b"\n").replace(b"\n", b"\r\n")
                    zf.writestr(rel, raw)
                elif fp.suffix.lower() == ".sh":
                    raw = fp.read_bytes().replace(b"\r\n", b"\n")
                    zf.writestr(rel, raw)
                else:
                    zf.write(fp, arcname=rel)
    print(f"Built Local Server ZIP: {zip_path} ({zip_path.stat().st_size:,} bytes)")
    return zip_path


if __name__ == "__main__":
    build_xpi()
    build_local_server_zip()
