"""Shared helpers: where the source photos are and how a photo is named."""

import re
from pathlib import Path

HERE = Path(__file__).parent
ROOT = HERE.parents[1]
SCENES = ROOT / "src" / "datasets" / "photo-scenes" / "files"
OUT = HERE / "out"

# Unsplash downloads are named <photographer>-<11-character photo ID>-unsplash.<ext>.
UNSPLASH = re.compile(r"^.*?(?P<id>[A-Za-z0-9_-]{11})-unsplash$")


def photo_id(path: Path) -> str:
    match = UNSPLASH.match(path.stem)
    return match["id"] if match else path.stem


def sources(folder: Path) -> dict[str, Path]:
    """One source image per photo ID, preferring JPEG over WebP and PNG."""
    rank = {".jpg": 0, ".jpeg": 0, ".png": 1, ".webp": 2}
    found: dict[str, Path] = {}
    for path in sorted(folder.iterdir()):
        suffix = path.suffix.lower()
        if suffix not in rank:
            continue
        key = photo_id(path)
        if key not in found or rank[suffix] < rank[found[key].suffix.lower()]:
            found[key] = path
    return found
