import io
import cv2
import numpy as np
from PIL import Image

from src.cv.barcode_reader import detect_barcodes_and_qr, verify_ean13_checksum


_EAN_PARITY = {
    "0": "LLLLLL",
    "8": "LGLGGL",
}
_L_CODE = {
    "0": "0001101", "1": "0011001", "2": "0010011", "3": "0111101", "4": "0100011",
    "5": "0110001", "6": "0101111", "7": "0111011", "8": "0110111", "9": "0001011",
}
_G_CODE = {k: "".join("1" if c == "0" else "0" for c in v[::-1]) for k, v in _L_CODE.items()}
_R_CODE = {k: "".join("1" if c == "0" else "0" for c in v) for k, v in _L_CODE.items()}


def _render_ean13_png_bytes(digits13: str, module_px: int = 3, height: int = 160) -> bytes:
    assert len(digits13) == 13 and digits13.isdigit()
    parity = _EAN_PARITY.get(digits13[0], "LLLLLL")
    bits = ["0" * 18, "101"]
    for i, ch in enumerate(digits13[1:7]):
        bits.append(_L_CODE[ch] if parity[i] == "L" else _G_CODE[ch])
    bits.append("01010")
    for ch in digits13[7:]:
        bits.append(_R_CODE[ch])
    bits.extend(["101", "0" * 18])
    row = np.array([0 if b == "1" else 255 for b in "".join(bits)], dtype=np.uint8)
    bar_img = np.repeat(np.tile(row, (height, 1)), module_px, axis=1)
    canvas = np.full((height + 160, bar_img.shape[1] + 160, 3), 255, dtype=np.uint8)
    canvas[80 : 80 + height, 80 : 80 + bar_img.shape[1]] = cv2.cvtColor(bar_img, cv2.COLOR_GRAY2BGR)
    buf = io.BytesIO()
    Image.fromarray(cv2.cvtColor(canvas, cv2.COLOR_BGR2RGB)).save(buf, format="PNG")
    return buf.getvalue()


def test_ean13_checksum_validation_and_detection():
    # Valid Indian EAN-13 (check digit 6) and invalid-checksum sibling (check digit 7)
    assert verify_ean13_checksum("8901052020706") is True
    assert verify_ean13_checksum("8901052020707") is False
    assert verify_ean13_checksum("12345") is None

    res = detect_barcodes_and_qr(_render_ean13_png_bytes("8901052020706"))
    assert res["status"] == "DETECTED"
    assert res["counts"]["barcodes"] == 1
    assert res["counts"]["ean13_valid"] == 1
    item = res["items"][0]
    assert item["code"] == "8901052020706"
    assert item["ean13_checksum_valid"] is True
    assert item["zero_penalty_applied"] if "zero_penalty_applied" in item else res["zero_penalty_applied"] is True


def test_qr_code_detection_and_missing_zero_penalty():
    encoder = cv2.QRCodeEncoder_create()
    qr_mat = encoder.encode("https://trustsphere.example/product/8901052020706")
    qr_large = cv2.resize(qr_mat, (240, 240), interpolation=cv2.INTER_NEAREST)
    canvas = np.full((320, 320, 3), 255, dtype=np.uint8)
    canvas[40:280, 40:280] = cv2.cvtColor(qr_large, cv2.COLOR_GRAY2BGR)
    ok, png_buf = cv2.imencode(".png", canvas)
    assert ok

    qr_res = detect_barcodes_and_qr(png_buf.tobytes())
    assert qr_res["status"] == "DETECTED"
    assert qr_res["counts"]["qr_codes"] == 1
    assert qr_res["items"][0]["code"] == "https://trustsphere.example/product/8901052020706"
    assert qr_res["items"][0]["is_qr"] is True
    assert qr_res["real_photo_validation_status"] == "UNTESTED_ON_USER_REAL_PHOTOS"

    # Blank image -> NONE_DETECTED with zero penalty; invalid bytes -> UNASSESSED with zero penalty
    blank_buf = io.BytesIO()
    Image.new("RGB", (300, 300), (245, 240, 234)).save(blank_buf, format="PNG")
    none_res = detect_barcodes_and_qr(blank_buf.getvalue())
    assert none_res["status"] == "NONE_DETECTED"
    assert none_res["zero_penalty_applied"] is True

    bad_res = detect_barcodes_and_qr(b"not-an-image")
    assert bad_res["status"] == "UNASSESSED"
    assert bad_res["zero_penalty_applied"] is True
