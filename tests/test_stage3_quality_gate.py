from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

from src.cv.image_quality import compute_quality_gate, evaluate_pil_quality

ROOT = Path(__file__).resolve().parents[1]


def _make_sharp_white_packaging(width: int = 1200, height: int = 900) -> Image.Image:
    """Generates a crisp white carton label with dark printed text."""
    img = Image.new("RGB", (width, height), color=(248, 248, 248))
    draw = ImageDraw.Draw(img)
    font = ImageFont.load_default(size=42) if hasattr(ImageFont, "load_default") else ImageFont.load_default()
    draw.rectangle([40, 40, width - 40, height - 40], outline=(60, 50, 45), width=6)
    draw.text((100, 180), "PURE WHITE CARTON", fill=(25, 25, 25), font=font)
    draw.text((100, 320), "MRP Rs. 250.00 Net Qty 200 g", fill=(25, 25, 25), font=font)
    draw.text((100, 460), "Batch B2045 Mfd 08/2026", fill=(25, 25, 25), font=font)
    return img


def test_white_packaging_is_not_flagged_as_glare_and_passes():
    white_box = _make_sharp_white_packaging()
    res = evaluate_pil_quality(white_box)
    gate = res["quality_gate"]
    assert gate["blur_eval_width"] == 800
    assert gate["glare_status"] == "PASS", f"White packaging falsely flagged as glare: {gate}"
    assert gate["glare_pct"] < 0.8
    assert gate["blur_status"] == "PASS"
    assert gate["resolution_status"] == "PASS"
    assert gate["gate_status"] == "PASS"
    assert gate["retake_advice"] == []
    assert gate["thresholds_status"] == "PROVISIONAL_PENDING_USER_CALIBRATION"


def test_blurry_and_low_res_trigger_retake_advice():
    sharp_arr = np.array(_make_sharp_white_packaging())
    blurred = cv2.GaussianBlur(sharp_arr, (31, 31), 9.0)
    blur_gate = compute_quality_gate(Image.fromarray(blurred))
    assert blur_gate["blur_status"] == "FAIL"
    assert blur_gate["gate_status"] == "FAIL"
    assert "BLURRY_IMAGE" in blur_gate["issues"]
    assert any("steady" in tip.lower() or "autofocus" in tip.lower() for tip in blur_gate["retake_advice"])

    tiny_gate = compute_quality_gate(_make_sharp_white_packaging(width=240, height=180))
    assert tiny_gate["resolution_status"] == "FAIL"
    assert tiny_gate["gate_status"] == "FAIL"
    assert "LOW_RESOLUTION" in tiny_gate["issues"]


def test_specular_glare_hotspot_detected_with_retake_advice():
    # Dark brown/textured packaging with sharp text and a bright saturated specular flash patch
    img = Image.new("RGB", (1000, 800), color=(90, 58, 42))
    draw = ImageDraw.Draw(img)
    font = ImageFont.load_default(size=36) if hasattr(ImageFont, "load_default") else ImageFont.load_default()
    draw.text((80, 120), "TRUSTSPHERE SAMPLE PACK", fill=(240, 232, 220), font=font)
    draw.text((80, 560), "MRP Rs. 499.00 Net Qty 500 ml", fill=(240, 232, 220), font=font)

    arr = np.array(img, dtype=np.float32)
    yy, xx = np.ogrid[:800, :1000]
    dist2 = (xx - 500) ** 2 + (yy - 360) ** 2
    # Radial flash glare core clipped to 255 + soft specular falloff halo (~1.5% area)
    halo = np.exp(-dist2 / (2.0 * 110.0 ** 2))[:, :, None]
    arr = np.clip(arr + halo * 240.0, 0, 255).astype(np.uint8)

    glare_gate = compute_quality_gate(Image.fromarray(arr))
    assert glare_gate["glare_hotspot_count"] >= 1
    assert glare_gate["glare_status"] in ("WARN", "FAIL")
    assert "SPECULAR_GLARE_DETECTED" in glare_gate["issues"]
    assert any("glare" in tip.lower() or "flash" in tip.lower() for tip in glare_gate["retake_advice"])


def test_real_blur_vs_clear_phone_photos_fixed_width():
    blur_p = ROOT / "data" / "ocr_heldout_images" / "catch_blacksalt_blur_lowres.jpg"
    clear_p = ROOT / "data" / "ocr_heldout_images" / "catch_blacksalt_clear_curved.jpg"
    if blur_p.exists() and clear_p.exists():
        g_blur = compute_quality_gate(Image.open(blur_p))
        g_clear = compute_quality_gate(Image.open(clear_p))
        assert g_blur["blur_score_fixed_800"] < g_clear["blur_score_fixed_800"]
        assert g_blur["blur_status"] == "FAIL"
        assert g_clear["blur_status"] == "PASS"
