import io
import subprocess
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

from src.cv.image_comparator import compare_image_sets, extract_foreground_stats


class _StubClipEngine:
    """Deterministic unit-norm embedding stub keyed by pixel cues for fast isolated tests."""

    session = True

    def extract_embedding(self, pil_img: Image.Image):
        arr = np.array(pil_img.resize((64, 64)), dtype=np.float32)
        # Distinct structural cues so different shapes/scenes separate cleanly without hardcoded verdicts
        edges_h = float(np.mean(np.abs(np.diff(arr, axis=1))))
        edges_v = float(np.mean(np.abs(np.diff(arr, axis=0))))
        center = arr[16:48, 16:48].mean(axis=(0, 1))
        border = np.concatenate([arr[:6, :].reshape(-1, 3), arr[-6:, :].reshape(-1, 3)], axis=0).mean(axis=0)
        contrast = float(np.linalg.norm(center - border))
        # High contrast object with sharp silhouette vs uniform flat surface
        is_bottle_like = 1.0 if (contrast > 30.0 and edges_h > 4.0) else 0.0
        vec = np.array([
            is_bottle_like,
            1.0 - is_bottle_like,
            edges_v / 60.0,
            edges_h / 60.0,
        ] + [0.0] * 508, dtype=np.float32)
        vec = vec / max(1e-8, float(np.linalg.norm(vec)))
        return vec, 1.0


def _to_png_bytes(img: Image.Image) -> bytes:
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def _draw_shoe_product(color: tuple) -> Image.Image:
    im = Image.new("RGB", (600, 600), (248, 245, 240))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle([90, 180, 510, 420], radius=45, fill=color, outline=(30, 25, 20), width=6)
    d.rectangle([105, 375, 495, 420], fill=(238, 235, 228), outline=(45, 40, 35), width=3)
    for x in range(180, 340, 24):
        d.line([(x, 195), (x + 12, 265)], fill=(242, 242, 242), width=5)
    d.line([(160, 310), (430, 300), (410, 340), (160, 340)], fill=(245, 240, 230), width=5)
    font = ImageFont.load_default()
    d.text((190, 275), "SERIES-X RUNNER PRO", fill=(245, 242, 236), font=font)
    return im


def test_consistent_and_different_variant_without_saying_fake():
    engine = _StubClipEngine()
    listing = [{"bytes": _to_png_bytes(_draw_shoe_product((28, 42, 130))), "image_url": "https://example.com/list.jpg"}]
    buyer_same = _to_png_bytes(_draw_shoe_product((32, 46, 135)))
    buyer_red = _to_png_bytes(_draw_shoe_product((185, 32, 36)))

    res = compare_image_sets(
        listing_images=listing,
        target_images=[
            {"bytes": buyer_same, "image_url": "https://example.com/buyer1.jpg"},
            {"bytes": buyer_red, "image_url": "https://example.com/buyer2.jpg"},
        ],
        buyer_variant_known=False,
        clip_engine=engine,
    )
    assert res["status"] == "ASSESSED"
    assert res["zero_penalty_applied"] is True
    assert res["summary"] == {"total": 2, "consistent": 1, "different": 1, "cannot_tell": 0}

    p0, p1 = res["pairs"][0], res["pairs"][1]
    assert p0["verdict"] == "CONSISTENT"
    assert p1["verdict"] == "DIFFERENT"
    assert "may be a different variant" in p1["reason"].lower()
    assert "fake" not in p1["reason"].lower()
    assert "counterfeit" not in p1["reason"].lower()


def test_unreliable_foreground_packaging_and_missing_photos_behave_safely():
    engine = _StubClipEngine()
    listing = [{"bytes": _to_png_bytes(_draw_shoe_product((28, 42, 130))), "image_url": "https://example.com/list.jpg"}]

    # 1. Close-up / uniform frame where foreground extraction fails -> don't judge colour -> CANNOT TELL
    flat_closeup = Image.new("RGB", (360, 360), (205, 175, 145))
    fg_stats = extract_foreground_stats(flat_closeup)
    assert fg_stats["reliable"] is False

    # 2. Blurry image -> CANNOT TELL
    blurry = Image.new("RGB", (120, 120), (140, 140, 140))

    # 3. Packaging-only text box -> CANNOT TELL
    pkg = Image.new("RGB", (500, 600), (242, 236, 225))
    d = ImageDraw.Draw(pkg)
    font = ImageFont.load_default()
    for row in range(12):
        d.text((30, 30 + row * 42), f"MRP Rs 499 NET WT 200G BATCH B{row} MFG 01/2026 PACKED BY CORP", fill=(20, 20, 20), font=font)

    res = compare_image_sets(
        listing_images=listing,
        target_images=[
            {"bytes": _to_png_bytes(flat_closeup)},
            {"bytes": _to_png_bytes(blurry)},
            {"bytes": _to_png_bytes(pkg)},
        ],
        clip_engine=engine,
    )
    assert res["summary"]["cannot_tell"] == 3
    for pair in res["pairs"]:
        assert pair["verdict"] == "CANNOT TELL"
        if pair["target_index"] == 0:
            assert pair["color_status"] == "UNASSESSED"
            assert pair["foreground_color_diff"] is None

    # 4. Missing images -> UNASSESSED with zero penalty
    empty_res = compare_image_sets([], [], clip_engine=engine)
    assert empty_res["status"] == "UNASSESSED"
    assert empty_res["zero_penalty_applied"] is True


def test_calibration_folder_script_runs(tmp_path: Path):
    pair_dir = tmp_path / "pair_demo"
    pair_dir.mkdir()
    _draw_shoe_product((30, 40, 120)).save(pair_dir / "listing.png")
    _draw_shoe_product((32, 44, 125)).save(pair_dir / "buyer.png")

    script_path = Path(__file__).resolve().parents[1] / "scripts" / "compare_photo_pairs.py"
    proc = subprocess.run(
        [sys.executable, str(script_path), "--folder", str(tmp_path)],
        capture_output=True,
        text=True,
        check=True,
    )
    assert "pair_demo" in proc.stdout
    assert "sim=" in proc.stdout and "color_diff=" in proc.stdout and "verdict=" in proc.stdout
