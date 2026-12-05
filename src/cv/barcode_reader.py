"""
Stage 2: Barcode & QR Code Detection + GS1 / EAN-13 Checksum Verification.

Uses OpenCV native BarcodeDetector & QRCodeDetector on EXIF-upright images.
Guarantees:
- Zero fabricated barcodes or checksums.
- Missing / unreadable / unassessed barcodes always carry zero_penalty_applied=True.
"""

import io
import logging
from typing import Any, Dict, List, Optional, Tuple

import cv2
import numpy as np
from PIL import Image, ImageOps

logger = logging.getLogger(__name__)


def verify_gs1_checksum(code: str, expected_lengths: Tuple[int, ...] = (8, 12, 13)) -> Optional[bool]:
    """Validates GS1 GTIN check digit (EAN-8, UPC-A, EAN-13). Returns None if format is non-matching."""
    cleaned = (code or "").strip()
    if not cleaned.isdigit() or len(cleaned) not in expected_lengths:
        return None
    payload = [int(ch) for ch in cleaned[:-1]]
    check_digit = int(cleaned[-1])
    weighted_sum = sum(d * (3 if idx % 2 == 0 else 1) for idx, d in enumerate(reversed(payload)))
    expected = (10 - (weighted_sum % 10)) % 10
    return expected == check_digit


def verify_ean13_checksum(code: str) -> Optional[bool]:
    """Strictly validates a 13-digit EAN-13 barcode check digit. Returns None if not 13 digits."""
    return verify_gs1_checksum(code, expected_lengths=(13,))


def _normalize_symbology(raw_type: str, code: str) -> str:
    t = (raw_type or "").strip().upper().replace("-", "_")
    if t == "NONE" or not t:
        if code.isdigit() and len(code) == 13:
            return "EAN_13"
        if code.isdigit() and len(code) == 8:
            return "EAN_8"
        if code.isdigit() and len(code) == 12:
            return "UPC_A"
        return "BARCODE"
    if "EAN_13" in t or "EAN13" in t:
        return "EAN_13"
    if "EAN_8" in t or "EAN8" in t:
        return "EAN_8"
    if "UPC_A" in t or "UPCA" in t:
        return "UPC_A"
    return t


def _pts_to_polygon_and_bbox(
    pts: Optional[np.ndarray], width: int, height: int
) -> Tuple[List[List[int]], Optional[List[int]], Optional[List[float]]]:
    if pts is None or pts.size == 0 or width <= 0 or height <= 0:
        return [], None, None
    arr = np.asarray(pts, dtype=float).reshape(-1, 2)
    poly = [[int(round(float(x))), int(round(float(y)))] for x, y in arr]
    xs = [p[0] for p in poly]
    ys = [p[1] for p in poly]
    x1, y1 = max(0, min(xs)), max(0, min(ys))
    x2, y2 = min(width, max(xs)), min(height, max(ys))
    norm_bbox = [
        round(x1 / width, 5),
        round(y1 / height, 5),
        round(x2 / width, 5),
        round(y2 / height, 5),
    ]
    return poly, [x1, y1, x2, y2], norm_bbox


def _unassessed_barcode_result(reason: str, dims: Optional[List[int]] = None) -> Dict[str, Any]:
    return {
        "status": "UNASSESSED",
        "counts": {"total": 0, "barcodes": 0, "qr_codes": 0, "ean13_valid": 0, "ean13_invalid": 0},
        "items": [],
        "image_dimensions": dims,
        "real_photo_validation_status": "UNTESTED_ON_USER_REAL_PHOTOS",
        "zero_penalty_applied": True,
        "reason": reason,
    }


def detect_barcodes_and_qr(img_bytes: Optional[bytes]) -> Dict[str, Any]:
    """Detects 1D barcodes (with EAN-13 checksum check) and QR codes in EXIF-upright image bytes."""
    if not img_bytes:
        return _unassessed_barcode_result("EMPTY_IMAGE_BYTES")

    try:
        with Image.open(io.BytesIO(img_bytes)) as raw_im:
            pil_im = ImageOps.exif_transpose(raw_im).convert("RGB")
            rgb = np.array(pil_im, dtype=np.uint8)
    except Exception as exc:
        return _unassessed_barcode_result(f"IMAGE_DECODE_FAILED: {exc}")

    height, width = rgb.shape[:2]
    bgr = cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR)
    gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)

    barcode_det = getattr(cv2, "barcode", None)
    qr_det_cls = getattr(cv2, "QRCodeDetector", None)
    if barcode_det is None and qr_det_cls is None:
        return _unassessed_barcode_result("OPENCV_BARCODE_AND_QR_UNAVAILABLE", [width, height])

    items: List[Dict[str, Any]] = []
    seen = set()

    # 1. 1D Barcodes (EAN-13, EAN-8, UPC-A, etc.)
    if barcode_det is not None:
        try:
            bd = barcode_det.BarcodeDetector()
            candidates: List[Tuple[str, str, Optional[np.ndarray]]] = []

            def _try_barcode_pass(mat: np.ndarray, scale: float, pad_x: int, pad_y: int) -> None:
                ok, infos, types, pts = bd.detectAndDecodeWithType(mat)
                if not infos:
                    return
                mh, mw = mat.shape[:2]
                for idx, code in enumerate(infos):
                    code_str = (code or "").strip()
                    raw_type = types[idx] if types and idx < len(types) else ""
                    pt = pts[idx] if pts is not None and idx < len(pts) else None
                    if not code_str and pt is not None:
                        box = np.asarray(pt, dtype=np.float32).reshape(-1, 2)
                        cx, cy = box.mean(axis=0)
                        padded = box.copy()
                        padded[:, 0] = np.clip(cx + (box[:, 0] - cx) * 1.25, 0, mw - 1)
                        padded[:, 1] = np.clip(cy + (box[:, 1] - cy) * 1.10, 0, mh - 1)
                        ok_p, p_infos, p_types = bd.decodeWithType(mat, padded.reshape(1, -1, 2))
                        if ok_p and p_infos and (p_infos[0] or "").strip():
                            code_str = p_infos[0].strip()
                            raw_type = p_types[0] if p_types else raw_type
                            pt = padded
                    if not code_str:
                        continue
                    mapped_pt = None
                    if pt is not None:
                        mapped_pt = np.asarray(pt, dtype=np.float32).reshape(-1, 2).copy()
                        mapped_pt[:, 0] = (mapped_pt[:, 0] - pad_x) / scale
                        mapped_pt[:, 1] = (mapped_pt[:, 1] - pad_y) / scale
                    candidates.append((code_str, str(raw_type), mapped_pt))

            # Build progressive passes: native -> gray -> quiet-zone + CLAHE contrast -> upscaled quiet-zone pass
            clahe_gray = cv2.createCLAHE(clipLimit=2.5, tileGridSize=(8, 8)).apply(gray)
            qz_x = max(80, int(round(width * 0.20)))
            qz_y = max(120, int(round(height * 0.40)))
            clahe_qz = cv2.copyMakeBorder(clahe_gray, qz_y, qz_y, qz_x, qz_x, cv2.BORDER_CONSTANT, value=255)

            passes: List[Tuple[np.ndarray, float, int, int]] = [
                (bgr, 1.0, 0, 0),
                (gray, 1.0, 0, 0),
                (clahe_qz, 1.0, qz_x, qz_y),
            ]
            if max(width, height) < 1600:
                up_scale = 2.0
                up_gray = cv2.resize(clahe_gray, None, fx=up_scale, fy=up_scale, interpolation=cv2.INTER_CUBIC)
                up_gray = cv2.GaussianBlur(up_gray, (3, 3), 0.7)
                uqz_x = max(80, int(round(up_gray.shape[1] * 0.15)))
                uqz_y = max(120, int(round(up_gray.shape[0] * 0.25)))
                up_qz = cv2.copyMakeBorder(up_gray, uqz_y, uqz_y, uqz_x, uqz_x, cv2.BORDER_CONSTANT, value=255)
                passes.append((up_qz, up_scale, uqz_x, uqz_y))

            for mat, sc, px, py in passes:
                _try_barcode_pass(mat, sc, px, py)
                if candidates:
                    break

            for code_str, raw_type, pt in candidates:
                symbology = _normalize_symbology(raw_type, code_str)
                key = ("BARCODE", symbology, code_str)
                if key in seen:
                    continue
                seen.add(key)
                ean13_valid = verify_ean13_checksum(code_str)
                checksum_valid = ean13_valid if ean13_valid is not None else verify_gs1_checksum(code_str)
                poly, bbox, norm_bbox = _pts_to_polygon_and_bbox(pt, width, height)
                items.append({
                    "code": code_str,
                    "symbology": symbology,
                    "is_qr": False,
                    "ean13_checksum_valid": ean13_valid,
                    "checksum_valid": checksum_valid,
                    "polygon": poly,
                    "bbox": bbox,
                    "norm_bbox": norm_bbox,
                })
        except Exception as exc:
            logger.debug("BarcodeDetector execution error: %s", exc)

    # 2. QR Codes (Multi-QR first, single-QR fallback)
    if qr_det_cls is not None:
        try:
            qd = qr_det_cls()
            qr_candidates: List[Tuple[str, Optional[np.ndarray]]] = []
            ok_multi, q_infos, q_pts, _ = qd.detectAndDecodeMulti(bgr)
            if ok_multi and q_infos:
                for idx, payload in enumerate(q_infos):
                    p_str = (payload or "").strip()
                    if p_str:
                        pt = q_pts[idx] if q_pts is not None and idx < len(q_pts) else None
                        qr_candidates.append((p_str, pt))
            if not qr_candidates:
                single_text, single_pts, _ = qd.detectAndDecode(bgr)
                if single_text and single_text.strip():
                    pt = single_pts[0] if single_pts is not None and len(single_pts) > 0 else None
                    qr_candidates.append((single_text.strip(), pt))

            for payload, pt in qr_candidates:
                key = ("QR", "QR_CODE", payload)
                if key in seen:
                    continue
                seen.add(key)
                poly, bbox, norm_bbox = _pts_to_polygon_and_bbox(pt, width, height)
                items.append({
                    "code": payload,
                    "symbology": "QR_CODE",
                    "is_qr": True,
                    "ean13_checksum_valid": None,
                    "checksum_valid": None,
                    "polygon": poly,
                    "bbox": bbox,
                    "norm_bbox": norm_bbox,
                })
        except Exception as exc:
            logger.debug("QRCodeDetector execution error: %s", exc)

    barcodes_count = sum(1 for it in items if not it["is_qr"])
    qr_count = sum(1 for it in items if it["is_qr"])
    ean13_valid_cnt = sum(1 for it in items if it["ean13_checksum_valid"] is True)
    ean13_invalid_cnt = sum(1 for it in items if it["ean13_checksum_valid"] is False)

    return {
        "status": "DETECTED" if items else "NONE_DETECTED",
        "counts": {
            "total": len(items),
            "barcodes": barcodes_count,
            "qr_codes": qr_count,
            "ean13_valid": ean13_valid_cnt,
            "ean13_invalid": ean13_invalid_cnt,
        },
        "items": items,
        "image_dimensions": [width, height],
        "real_photo_validation_status": "UNTESTED_ON_USER_REAL_PHOTOS",
        "zero_penalty_applied": True,
    }
