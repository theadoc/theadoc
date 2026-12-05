"""Resize source photos into the photo-scenes dataset as WebP.

  python3 resize.py ~/SCRIPTS/156_describe_photos_test/example_img
"""

import argparse
import json
from pathlib import Path

from PIL import Image, ImageOps

from photos import SCENES, sources

EDGE = 1280
QUALITY = 78


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("source", type=Path)
    args = ap.parse_args()
    folder = SCENES / "photos"
    folder.mkdir(parents=True, exist_ok=True)
    photos = []
    for key, path in sources(args.source).items():
        out = folder / f"{key}.webp"
        if not out.exists():
            with Image.open(path) as image:
                image = ImageOps.exif_transpose(image).convert("RGB")
                image.thumbnail((EDGE, EDGE), Image.Resampling.LANCZOS)
                image.save(out, "WEBP", quality=QUALITY, method=6)
        with Image.open(out) as image:
            photos.append({"id": key, "path": f"photos/{key}.webp", "width": image.width, "height": image.height})
    (SCENES / "photos.json").write_text(json.dumps(photos, indent=2) + "\n")
    total = sum((folder / f"{p['id']}.webp").stat().st_size for p in photos)
    print(f"{len(photos)} photos, {total / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
