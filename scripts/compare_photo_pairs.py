"""
Calibration runner for Stage 5 / Part 1 pairwise image comparator on a folder of photo pairs.

Supported folder layouts:
1. Subdirectories per pair containing `listing.*` and `buyer.*`:
   folder/pair_01/listing.jpg + folder/pair_01/buyer.jpg
2. Flat file pairs `<name>_listing.<ext>` and `<name>_buyer.<ext>`.

Usage:
  .venv\\Scripts\\python.exe scripts/compare_photo_pairs.py --folder path/to/pairs
"""

import argparse
import sys
from pathlib import Path
from typing import List, Tuple

PROJECT_ROOT = Path(__file__).resolve().parents[1]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from src.cv.image_comparator import PROVISIONAL_COMPARATOR_THRESHOLDS, compare_image_sets

IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".webp", ".bmp"}


def discover_pairs(folder: Path) -> List[Tuple[str, Path, Path]]:
    pairs: List[Tuple[str, Path, Path]] = []
    if not folder.exists() or not folder.is_dir():
        return pairs

    for sub in sorted(p for p in folder.iterdir() if p.is_dir()):
        imgs = [f for f in sorted(sub.iterdir()) if f.is_file() and f.suffix.lower() in IMAGE_EXTS]
        listing = next((f for f in imgs if "listing" in f.stem.lower()), None)
        buyer = next((f for f in imgs if "buyer" in f.stem.lower() or "review" in f.stem.lower()), None)
        if not listing and len(imgs) >= 2:
            listing, buyer = imgs[0], imgs[1]
        if listing and buyer:
            pairs.append((sub.name, listing, buyer))

    flat_imgs = [f for f in sorted(folder.iterdir()) if f.is_file() and f.suffix.lower() in IMAGE_EXTS]
    by_prefix = {}
    for f in flat_imgs:
        stem = f.stem.lower()
        if stem.endswith("_listing"):
            by_prefix.setdefault(stem[:-8], {})["listing"] = f
        elif stem.endswith("_buyer"):
            by_prefix.setdefault(stem[:-6], {})["buyer"] = f
    for name, entry in sorted(by_prefix.items()):
        if "listing" in entry and "buyer" in entry:
            pairs.append((name, entry["listing"], entry["buyer"]))

    return pairs


def main():
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    if hasattr(sys.stderr, "reconfigure"):
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")

    parser = argparse.ArgumentParser(description="Run provisional image comparator across a folder of photo pairs")
    parser.add_argument("--folder", type=str, required=True, help="Directory of listing/buyer photo pairs")
    parser.add_argument("--buyer-variant-known", action="store_true", help="Set if buyer variant is explicitly known")
    args = parser.parse_args()

    pairs = discover_pairs(Path(args.folder))
    print(f"Found {len(pairs)} photo pair(s) | Thresholds: PROVISIONAL ({PROVISIONAL_COMPARATOR_THRESHOLDS})")
    for name, listing_path, buyer_path in pairs:
        res = compare_image_sets(
            listing_images=[{"image_path": str(listing_path)}],
            target_images=[{"image_path": str(buyer_path)}],
            buyer_variant_known=args.buyer_variant_known,
        )
        p = (res.get("pairs") or [{}])[0]
        sim = f"{p['clip_similarity']:.4f}" if isinstance(p.get("clip_similarity"), (int, float)) else "UNASSESSED"
        cdiff = f"{p['foreground_color_diff']:.2f}" if isinstance(p.get("foreground_color_diff"), (int, float)) else "UNASSESSED"
        print(f"{name} | sim={sim} | color_diff={cdiff} | verdict={p.get('verdict')} | {p.get('reason')}")


if __name__ == "__main__":
    main()
