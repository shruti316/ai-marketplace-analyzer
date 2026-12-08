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
    assert res["summary"]["total"] == 2
    assert res["summary"]["consistent"] == 1
    assert res["summary"]["visual_mismatch"] == 1
    assert res["summary"]["different"] == 1
    assert res["summary"]["insufficient_evidence"] == 0

    p0, p1 = res["pairs"][0], res["pairs"][1]
    assert p0["verdict"] == "Consistent"
    assert p1["verdict"] == "Visual Mismatch"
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
    assert res["summary"]["insufficient_evidence"] == 3
    for pair in res["pairs"]:
        assert pair["verdict"] == "Insufficient Evidence"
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
        encoding="utf-8",
        check=True,
    )
    assert "pair_demo" in proc.stdout
    assert "sim=" in proc.stdout and "color_diff=" in proc.stdout and "verdict=" in proc.stdout


def test_gallery_duplicates_verified_reference_and_ocr_brand_model():
    import base64
    from src.cv.clip_onnx_inference import ClipVisionInferenceEngine
    from src.ocr.statutory_label_extractor import StatutoryLabelExtractor

    engine = ClipVisionInferenceEngine()
    img_a = _to_png_bytes(_draw_shoe_product((28, 42, 130)))
    img_b = _to_png_bytes(_draw_shoe_product((28, 42, 130)))
    img_c = _to_png_bytes(_draw_shoe_product((180, 40, 40)))

    def _to_b64(raw: bytes) -> str:
        return "data:image/png;base64," + base64.b64encode(raw).decode("ascii")

    # 1. Standalone gallery evaluation checks duplicates (img_a == img_b) & verified-only reference rule
    gallery_res = engine.evaluate_listing_gallery(
        [
            {"image_base64": _to_b64(img_a), "source": "LISTING_URL"},
            {"image_base64": _to_b64(img_b), "source": "LISTING_URL"},
            {"image_base64": _to_b64(img_c), "source": "UPLOADED_PHOTO"},
        ],
        expected_brand="UnknownTestBrand",
    )
    assert gallery_res["images_processed"] == 3
    assert gallery_res["duplicate_images_count"] >= 1
    assert 0 <= gallery_res["cv_analysis_score"] <= 100
    assert gallery_res["primary_result"]["visual_alignment"]["verdict"] == "REFERENCE_UNAVAILABLE"

    # 2. OCR extracts brand_name and product_name cleanly when present
    ocr_out = StatutoryLabelExtractor.extract(
        raw_text="Brooke Bond Tea\nHindustan Unilever Limited\nBrand: PUMA\nProduct: Smash V2 Unisex Sneaker (365215-01)\nMRP: Rs. 4,499 (Incl. of all taxes)\nNet Qty: 1 Pair",
        lines=[
            {"text": "Brooke Bond Tea", "confidence": 0.91},
            {"text": "Hindustan Unilever Limited", "confidence": 0.90},
            {"text": "Brand: PUMA", "confidence": 0.92},
            {"text": "Product: Smash V2 Unisex Sneaker (365215-01)", "confidence": 0.90},
            {"text": "MRP: Rs. 4,499 (Incl. of all taxes)", "confidence": 0.95},
            {"text": "Net Qty: 1 Pair", "confidence": 0.91},
        ],
    )
    assert ocr_out["fields"]["brand_name"]["validation_status"] != "NOT_VISIBLE_ON_IMAGE"
    assert ocr_out["fields"]["manufacturer"]["normalized_value"] == "Hindustan Unilever Limited"
    assert ocr_out["fields"]["product_name"]["normalized_value"] is not None
    assert ocr_out["fields"]["mrp"]["normalized_value"] is not None

    # 3. 6 listing vs 6 buyer photos comparison preserves 6+6 bounds and palette_color_diff metric
    six_listing = [{"bytes": _to_png_bytes(_draw_shoe_product((28, 42, 130 + i)))} for i in range(6)]
    six_buyers = [{"bytes": _to_png_bytes(_draw_shoe_product((30, 44, 132 + i)))} for i in range(6)]
    cmp_6 = compare_image_sets(listing_images=six_listing, target_images=six_buyers, clip_engine=_StubClipEngine())
    assert cmp_6["status"] == "ASSESSED"
    assert cmp_6["summary"]["total"] == 6
    assert len(cmp_6["pairs"]) == 6
    assert cmp_6["pairs"][0].get("palette_color_diff") is not None
