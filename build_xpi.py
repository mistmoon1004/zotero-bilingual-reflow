#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Package zotero-plugin/ into a distributable .xpi file in dist/."""

import json
import zipfile
from pathlib import Path

ROOT = Path(__file__).parent.resolve()
PLUGIN_DIR = ROOT / "zotero-plugin"
DIST_DIR = ROOT / "dist"


def build() -> Path:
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


if __name__ == "__main__":
    build()
