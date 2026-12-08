#!/usr/bin/env python3
"""Package the TrustSphere Chrome Manifest V3 extension cleanly for distribution."""

from __future__ import annotations

import zipfile
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
EXTENSION_DIR = REPO_ROOT / "extension"
DIST_DIR = REPO_ROOT / "dist"
OUTPUT_ZIP = DIST_DIR / "trustsphere-extension.zip"


def package_extension() -> Path:
    if not EXTENSION_DIR.is_dir():
        raise FileNotFoundError(f"Extension directory not found: {EXTENSION_DIR}")

    DIST_DIR.mkdir(parents=True, exist_ok=True)
    file_count = 0
    with zipfile.ZipFile(OUTPUT_ZIP, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for path in sorted(EXTENSION_DIR.rglob("*")):
            if path.is_file() and "__pycache__" not in path.parts:
                rel = path.relative_to(EXTENSION_DIR)
                zf.write(path, arcname=rel.as_posix())
                file_count += 1

    print(f"Packaged {file_count} extension files -> {OUTPUT_ZIP}")
    return OUTPUT_ZIP


if __name__ == "__main__":
    package_extension()
