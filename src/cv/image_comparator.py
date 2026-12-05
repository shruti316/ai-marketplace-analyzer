"""
Pairwise Product Image Comparator (CLIP ViT-B/32 Cosine Similarity + Foreground Colour Difference).

Guarantees:
- Never invents metrics or claims counterfeiting/fraud.
- Missing images or missing CLIP runtime return UNASSESSED with zero penalty.
- Unrelated, packaging-only, close-up, unreliable-quality, or unreliable-foreground photos return CANNOT TELL.
- Foreground colour is never judged when foreground extraction fails.
- Colour differences without known buyer variant explicitly note "may be a different variant".
"""

import argparse
import base64
import io
import json
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import cv2
import numpy as np
from PIL import Image, ImageOps

PROJECT_ROOT = Path(__file__).resolve().parents[2]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from src.cv.clip_onnx_inference import ClipVisionInferenceEngine
from src.cv.image_quality import compute_quality_gate
from src.ocr.packaging_classifier import PackagingImageClassifier


PROVISIONAL_COMPARATOR_THRESHOLDS: Dict[str, Any] = {
    "blur_min_fixed_800": 45.0,
    "min_side_px": 160,
    "clip_same_view_min": 0.72,
    "fg_min_ratio": 0.06,
    "fg_max_ratio": 0.80,
    "fg_bg_sep_min": 8.0,
    "fg_color_delta_e_threshold": 22.0,
    "packaging_score_skip_threshold": 0.65,
}


def _decode_bytes_input(payload: Dict[str, Any]) -> Optional[bytes]:
    if isinstance(payload.get("bytes"), (bytes, bytearray)):
        return bytes(payload["bytes"])
    p = payload.get("image_path")
    if isinstance(p, str) and p.strip():
        fp = Path(p.strip())
        if fp.exists():
            return fp.read_bytes()
    b64 = payload.get("image_base64")
    if isinstance(b64, str) and b64.strip():
        raw = b64.strip()
        if "," in raw and raw.startswith("data:"):
            raw = raw.split(",", 1)[1]
        try:
            return base64.b64decode(raw)
        except Exception:
            return None
    return None


def _open_upright_rgb(img_bytes: bytes) -> Optional[Image.Image]:
    try:
        with Image.open(io.BytesIO(img_bytes)) as raw_im:
            return ImageOps.exif_transpose(raw_im).convert("RGB")
    except Exception:
        return None


def extract_foreground_stats(pil_img: Image.Image, thresholds: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """
    Separates foreground object from background via bounded GrabCut on a 256px max-side copy.
    Returns `reliable=False` (and `median_lab=None`) if foreground cannot be cleanly isolated.
    """
    cfg = dict(PROVISIONAL_COMPARATOR_THRESHOLDS)
    if thresholds:
        cfg.update(thresholds)

    w, h = pil_img.size
    if w < 32 or h < 32:
        return {"reliable": False, "fg_ratio": 0.0, "median_lab": None, "reason": "IMAGE_TOO_SMALL"}

    scale = 256.0 / max(w, h)
    rw = max(32, int(round(w * scale)))
    rh = max(32, int(round(h * scale)))
    small_rgb = np.array(pil_img.resize((rw, rh), Image.Resampling.BILINEAR), dtype=np.uint8)
    small_bgr = cv2.cvtColor(small_rgb, cv2.COLOR_RGB2BGR)

    # Check if image is nearly flat single colour (e.g., blank or solid close-up crop)
    if float(np.std(small_rgb)) < 4.0:
        return {"reliable": False, "fg_ratio": 0.0, "median_lab": None, "reason": "UNIFORM_FRAME_NO_FOREGROUND"}

    rect = (
        max(2, int(round(rw * 0.12))),
        max(2, int(round(rh * 0.12))),
        max(8, int(round(rw * 0.76))),
        max(8, int(round(rh * 0.76))),
    )
    mask = np.zeros((rh, rw), np.uint8)
    bgd_model = np.zeros((1, 65), np.float64)
    fgd_model = np.zeros((1, 65), np.float64)

    try:
        cv2.grabCut(small_bgr, mask, rect, bgd_model, fgd_model, 4, cv2.GC_INIT_WITH_RECT)
    except Exception:
        return {"reliable": False, "fg_ratio": 0.0, "median_lab": None, "reason": "GRABCUT_FAILED"}

    fg_mask = (mask == cv2.GC_FGD) | (mask == cv2.GC_PR_FGD)
    fg_ratio = float(np.mean(fg_mask))
    if fg_ratio < float(cfg["fg_min_ratio"]) or fg_ratio > float(cfg["fg_max_ratio"]):
        return {
            "reliable": False,
            "fg_ratio": round(fg_ratio, 4),
            "median_lab": None,
            "reason": "FOREGROUND_COVERAGE_UNRELIABLE",
        }

    # OpenCV 8-bit Lab: L in [0..255] (*100/255), a,b centered at 128
    lab_u8 = cv2.cvtColor(small_bgr, cv2.COLOR_BGR2LAB).astype(np.float32)
    lab = np.empty_like(lab_u8)
    lab[:, :, 0] = lab_u8[:, :, 0] * (100.0 / 255.0)
    lab[:, :, 1] = lab_u8[:, :, 1] - 128.0
    lab[:, :, 2] = lab_u8[:, :, 2] - 128.0

    fg_pixels = lab[fg_mask]
    bg_pixels = lab[~fg_mask]
    if fg_pixels.shape[0] < 20:
        return {"reliable": False, "fg_ratio": round(fg_ratio, 4), "median_lab": None, "reason": "TOO_FEW_FG_PIXELS"}

    fg_med = np.median(fg_pixels, axis=0)
    if bg_pixels.shape[0] >= 20:
        bg_med = np.median(bg_pixels, axis=0)
        fg_bg_sep = float(np.linalg.norm(fg_med - bg_med))
        if fg_bg_sep < float(cfg["fg_bg_sep_min"]):
            return {
                "reliable": False,
                "fg_ratio": round(fg_ratio, 4),
                "median_lab": None,
                "reason": "FOREGROUND_BACKGROUND_INSEPARABLE",
            }

    return {
        "reliable": True,
        "fg_ratio": round(fg_ratio, 4),
        "median_lab": [round(float(v), 2) for v in fg_med],
        "reason": "OK",
    }


def compute_foreground_color_diff(fg_a: Dict[str, Any], fg_b: Dict[str, Any]) -> Optional[float]:
    """Exposure-moderated CIELAB distance between two reliable foregrounds. Returns None if either is unreliable."""
    if not fg_a.get("reliable") or not fg_b.get("reliable"):
        return None
    lab_a = fg_a.get("median_lab")
    lab_b = fg_b.get("median_lab")
    if not lab_a or not lab_b:
        return None
    dl = (float(lab_a[0]) - float(lab_b[0])) * 0.6
    da = float(lab_a[1]) - float(lab_b[1])
    db = float(lab_a[2]) - float(lab_b[2])
    return round(float(np.sqrt(dl * dl + da * da + db * db)), 2)


def _measure_side_sharpness(items: List[Dict[str, Any]]) -> Dict[str, Any]:
    scores: List[float] = []
    for item in items:
        raw_bytes = _decode_bytes_input(item)
        if not raw_bytes:
            continue
        pil_im = _open_upright_rgb(raw_bytes)
        if pil_im is None:
            continue
        qgate = compute_quality_gate(pil_im)
        if isinstance(qgate.get("blur_score_fixed_800"), (int, float)):
            scores.append(float(qgate["blur_score_fixed_800"]))
    return {
        "photo_count": len(scores),
        "max_sharpness": round(max(scores), 2) if scores else None,
        "mean_sharpness": round(sum(scores) / len(scores), 2) if scores else None,
    }


def compare_image_sets(
    listing_images: List[Dict[str, Any]],
    target_images: List[Dict[str, Any]],
    buyer_variant_known: bool = False,
    clip_engine: Optional[ClipVisionInferenceEngine] = None,
    thresholds: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """
    Compares each target (buyer review or marketplace) photo against a list of listing/reference photos
    using CLIP ViT-B/32 cosine similarity + foreground CIELAB colour difference.
    Never stores buyer names and never alters trust scores.
    """
    cfg = dict(PROVISIONAL_COMPARATOR_THRESHOLDS)
    if thresholds:
        cfg.update(thresholds)

    unassessed_base = {
        "status": "UNASSESSED",
        "pairs": [],
        "summary": {"total": 0, "consistent": 0, "different": 0, "cannot_tell": 0},
        "listing_summary": {"photo_count": 0, "max_sharpness": None, "mean_sharpness": None},
        "target_summary": {"photo_count": 0, "max_sharpness": None, "mean_sharpness": None},
        "thresholds_status": "PROVISIONAL_PENDING_USER_CALIBRATION",
        "zero_penalty_applied": True,
    }

    if not listing_images or not target_images:
        return {
            **unassessed_base,
            "listing_summary": _measure_side_sharpness(listing_images or []),
            "target_summary": _measure_side_sharpness(target_images or []),
            "note": "Listing or comparison photos absent (UNASSESSED, zero penalty).",
        }

    engine = clip_engine or ClipVisionInferenceEngine()
    try:
        if engine.session is None:
            engine.load()
    except Exception as exc:
        return {**unassessed_base, "note": f"CLIP vision runtime unavailable ({exc}); returned UNASSESSED."}

    pkg_clf = PackagingImageClassifier(text_detector=None, rapid_ocr_instance=None)

    prepared_listings: List[Dict[str, Any]] = []
    for idx, item in enumerate(listing_images):
        raw_bytes = _decode_bytes_input(item)
        if not raw_bytes:
            continue
        pil_im = _open_upright_rgb(raw_bytes)
        if pil_im is None:
            continue
        try:
            emb, _ = engine.extract_embedding(pil_im)
        except Exception:
            continue
        qgate = compute_quality_gate(pil_im)
        fg = extract_foreground_stats(pil_im, cfg)
        clf = pkg_clf.classify_bytes(raw_bytes, image_source="LISTING_PHOTO")
        prepared_listings.append({
            "index": idx,
            "image_url": item.get("image_url"),
            "pil": pil_im,
            "emb": emb,
            "quality_gate": qgate,
            "fg": fg,
            "is_packaging": clf.classification_status == "PACKAGING_IMAGE_FOUND" and clf.packaging_score >= float(cfg["packaging_score_skip_threshold"]),
        })

    if not prepared_listings:
        return {**unassessed_base, "note": "No valid listing photos available for comparison (UNASSESSED)."}

    pairs: List[Dict[str, Any]] = []
    consistent_cnt = 0
    different_cnt = 0
    cannot_tell_cnt = 0

    for t_idx, t_item in enumerate(target_images):
        raw_bytes = _decode_bytes_input(t_item)
        if not raw_bytes:
            cannot_tell_cnt += 1
            pairs.append({
                "target_index": t_idx,
                "target_image_url": t_item.get("image_url"),
                "target_source": t_item.get("target_source"),
                "best_listing_index": None,
                "best_listing_image_url": None,
                "clip_similarity": None,
                "foreground_color_diff": None,
                "foreground_reliable": False,
                "color_status": "UNASSESSED",
                "target_blur_score": None,
                "verdict": "CANNOT TELL",
                "reason": "Photo could not be decoded cleanly.",
            })
            continue

        pil_im = _open_upright_rgb(raw_bytes)
        if pil_im is None:
            cannot_tell_cnt += 1
            pairs.append({
                "target_index": t_idx,
                "target_image_url": t_item.get("image_url"),
                "target_source": t_item.get("target_source"),
                "best_listing_index": None,
                "best_listing_image_url": None,
                "clip_similarity": None,
                "foreground_color_diff": None,
                "foreground_reliable": False,
                "color_status": "UNASSESSED",
                "target_blur_score": None,
                "verdict": "CANNOT TELL",
                "reason": "Unsupported or corrupted image payload.",
            })
            continue

        qgate = compute_quality_gate(pil_im)
        blur_800 = qgate.get("blur_score_fixed_800")
        min_side = qgate.get("resolution_min_side_px") or 0

        try:
            t_emb, _ = engine.extract_embedding(pil_im)
        except Exception:
            t_emb = None

        best_listing = None
        best_sim: Optional[float] = None
        if t_emb is not None:
            for l_entry in prepared_listings:
                sim = float(np.dot(t_emb, l_entry["emb"]))
                if best_sim is None or sim > best_sim:
                    best_sim = sim
                    best_listing = l_entry

        sim_rounded = round(best_sim, 4) if best_sim is not None else None
        target_fg = extract_foreground_stats(pil_im, cfg)
        listing_fg = best_listing["fg"] if best_listing else {"reliable": False}
        fg_ok = bool(target_fg.get("reliable") and listing_fg.get("reliable"))
        color_diff = compute_foreground_color_diff(listing_fg, target_fg) if fg_ok else None

        clf = pkg_clf.classify_bytes(raw_bytes, image_source="TARGET_PHOTO")
        target_is_packaging = (
            clf.classification_status == "PACKAGING_IMAGE_FOUND"
            and clf.packaging_score >= float(cfg["packaging_score_skip_threshold"])
        )

        # Conservative decision rules honoring every Part 1 constraint
        if min_side < int(cfg["min_side_px"]) or (blur_800 is not None and float(blur_800) < float(cfg["blur_min_fixed_800"])):
            verdict = "CANNOT TELL"
            reason = "Photo is too blurry or low-resolution for reliable visual comparison."
        elif target_is_packaging and best_listing is not None and not best_listing["is_packaging"]:
            verdict = "CANNOT TELL"
            reason = "Packaging-only photo; product inside cannot be visually compared."
        elif best_sim is None or best_sim < float(cfg["clip_same_view_min"]):
            verdict = "CANNOT TELL"
            pct_str = f"{round(best_sim * 100)}%" if best_sim is not None else "N/A"
            reason = f"Product view differs or appears unrelated/close-up (CLIP {pct_str}; below same-view cutoff)."
        elif not fg_ok or color_diff is None:
            verdict = "CANNOT TELL"
            reason = "Foreground could not be isolated cleanly; colour difference unassessed."
        elif color_diff >= float(cfg["fg_color_delta_e_threshold"]):
            verdict = "DIFFERENT"
            if buyer_variant_known:
                reason = f"Visible foreground colour difference (ΔE {color_diff:.1f}) on matching product view."
            else:
                reason = f"Visible foreground colour difference (ΔE {color_diff:.1f}) on matching product view; may be a different variant."
        else:
            verdict = "CONSISTENT"
            reason = f"Consistent product view and foreground colour (CLIP {round(best_sim * 100)}%, ΔE {color_diff:.1f})."

        if verdict == "CONSISTENT":
            consistent_cnt += 1
        elif verdict == "DIFFERENT":
            different_cnt += 1
        else:
            cannot_tell_cnt += 1

        pairs.append({
            "target_index": t_idx,
            "target_image_url": t_item.get("image_url"),
            "target_source": t_item.get("target_source"),
            "best_listing_index": best_listing["index"] if best_listing else None,
            "best_listing_image_url": best_listing["image_url"] if best_listing else None,
            "best_listing_blur_score": best_listing["quality_gate"].get("blur_score_fixed_800") if best_listing else None,
            "clip_similarity": sim_rounded,
            "foreground_color_diff": color_diff,
            "foreground_reliable": fg_ok,
            "color_status": "ASSESSED" if color_diff is not None else "UNASSESSED",
            "target_blur_score": blur_800,
            "verdict": verdict,
            "reason": reason,
        })

    listing_sharp = [
        float(l["quality_gate"]["blur_score_fixed_800"])
        for l in prepared_listings
        if isinstance(l["quality_gate"].get("blur_score_fixed_800"), (int, float))
    ]
    target_sharp = [
        float(p["target_blur_score"])
        for p in pairs
        if isinstance(p.get("target_blur_score"), (int, float))
    ]

    return {
        "status": "ASSESSED" if pairs else "UNASSESSED",
        "pairs": pairs,
        "summary": {
            "total": len(pairs),
            "consistent": consistent_cnt,
            "different": different_cnt,
            "cannot_tell": cannot_tell_cnt,
        },
        "listing_summary": {
            "photo_count": len(prepared_listings),
            "max_sharpness": round(max(listing_sharp), 2) if listing_sharp else None,
            "mean_sharpness": round(sum(listing_sharp) / len(listing_sharp), 2) if listing_sharp else None,
        },
        "target_summary": {
            "photo_count": len(target_sharp),
            "max_sharpness": round(max(target_sharp), 2) if target_sharp else None,
            "mean_sharpness": round(sum(target_sharp) / len(target_sharp), 2) if target_sharp else None,
        },
        "thresholds_status": "PROVISIONAL_PENDING_USER_CALIBRATION",
        "provisional_thresholds": PROVISIONAL_COMPARATOR_THRESHOLDS,
        "zero_penalty_applied": True,
    }


def main():
    parser = argparse.ArgumentParser(description="Pairwise Listing vs Buyer Photo Comparator")
    parser.add_argument("--input-json", type=str, required=True, help="JSON file with listing_images, target_images, buyer_variant_known")
    args = parser.parse_args()

    payload = json.loads(Path(args.input_json).read_text(encoding="utf-8"))
    res = compare_image_sets(
        listing_images=payload.get("listing_images") or [],
        target_images=payload.get("target_images") or [],
        buyer_variant_known=bool(payload.get("buyer_variant_known", False)),
    )
    print(json.dumps(res, ensure_ascii=False))


if __name__ == "__main__":
    main()
