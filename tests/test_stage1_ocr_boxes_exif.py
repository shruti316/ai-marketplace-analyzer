import io
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

from src.ocr.rapid_ocr_engine import DualScriptRapidOCREngine

ROOT = Path(__file__).resolve().parents[1]


def test_rotation_point_round_trip():
    """Exact inverse of cv2.rotate for 90, 180, and 270 degrees."""
    pw, ph = 320, 180
    sample_pts = [(12.0, 25.0), (200.0, 90.0), (310.0, 170.0)]
    rot_specs = [
        (90, cv2.ROTATE_90_CLOCKWISE),
        (180, cv2.ROTATE_180),
        (270, cv2.ROTATE_90_COUNTERCLOCKWISE),
    ]
    base = np.zeros((ph, pw), dtype=np.uint8)
    for idx, (x, y) in enumerate(sample_pts):
        base[int(y), int(x)] = 200 + idx

    for angle, rot_code in rot_specs:
        rotated = cv2.rotate(base, rot_code)
        for idx, (ox, oy) in enumerate(sample_pts):
            ys, xs = np.where(rotated == 200 + idx)
            assert len(xs) == 1 and len(ys) == 1
            rx, ry = float(xs[0]), float(ys[0])
            ix, iy = DualScriptRapidOCREngine.invert_rotation_point(rx, ry, angle, pw, ph)
            assert abs(ix - ox) < 1e-6 and abs(iy - oy) < 1e-6, f"Mismatch for angle={angle}"


def test_exif_orientation_box_alignment_and_real_rotated_photo():
    """EXIF orientation-6 image and real rotated packaging photo return upright display-space boxes."""
    # Create an upright packaging label in memory
    w, h = 600, 320
    img = Image.new("RGB", (w, h), color=(248, 244, 238))
    draw = ImageDraw.Draw(img)
    font = ImageFont.load_default(size=26) if hasattr(ImageFont, "load_default") else ImageFont.load_default()
    draw.text((40, 60), "MRP Rs 250.00", fill=(30, 25, 20), font=font)
    draw.text((40, 160), "Net Qty 200 g", fill=(30, 25, 20), font=font)

    # Rotate pixels 90 deg CCW on disk & tag EXIF Orientation=6 (rotate 90 CW to display upright)
    stored = img.rotate(90, expand=True)
    exif = Image.Exif()
    exif[274] = 6  # Orientation: Rotate 90 CW
    buf = io.BytesIO()
    stored.save(buf, format="JPEG", exif=exif.tobytes(), quality=95)
    exif_bytes = buf.getvalue()

    engine = DualScriptRapidOCREngine.get_instance()
    res = engine.recognize_bytes(exif_bytes, language_mode="en", try_rotations=True)

    assert res["image_dimensions"] == [w, h], f"Expected upright dimensions {[w, h]}, got {res['image_dimensions']}"
    assert len(res["lines"]) >= 1
    assert any("250" in ln["text"] or "mrp" in ln["text"].lower() or "200" in ln["text"] for ln in res["lines"])

    for ln in res["lines"]:
        bx, by, bw, bh = ln["bbox"]
        assert 0.0 <= bx < w and 0.0 <= by < h
        assert bx + bw <= w + 2.0 and by + bh <= h + 2.0
        assert ln["norm_bbox"] is not None
        assert all(0.0 <= v <= 1.0 for v in ln["norm_bbox"])

    # Real phone/rotated packaging photo check
    real_rot = ROOT / "data" / "ocr_benchmark_images" / "8901052034598_rot90.jpg"
    if real_rot.exists():
        real_res = engine.recognize_bytes(real_rot.read_bytes(), language_mode="en", try_rotations=True)
        rw, rh = real_res["image_dimensions"]
        assert rw > 0 and rh > 0 and len(real_res["lines"]) > 0
        for ln in real_res["lines"]:
            bx, by, bw, bh = ln["bbox"]
            assert -2.0 <= bx <= rw + 2.0 and -2.0 <= by <= rh + 2.0
            assert bw >= 0.0 and bh >= 0.0
