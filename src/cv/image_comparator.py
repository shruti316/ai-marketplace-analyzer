"""
Pairwise Product Image Comparator (Multi-Crop CLIP ViT-B/32 + Foreground Colour & Structural Features).

Guarantees:
- Never invents metrics or claims counterfeiting/fraud.
- Missing images or missing CLIP runtime return UNASSESSED with zero penalty.
- Tolerates different backgrounds, camera angles, lighting, and normal quality variation.
- Foreground colour is never judged when foreground extraction fails.
- Uses evidence-based verdicts: Consistent, Minor Differences, Visual Mismatch, Insufficient Evidence.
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
    "blur_min_fixed_800": 20.0,
    "min_side_px": 96,
    "clip_consistent_min": 0.74,
    "clip_minor_diff_min": 0.56,
    "fg_min_ratio": 0.05,
    "fg_max_ratio": 0.85,
    "fg_bg_sep_min": 7.0,
    "fg_color_minor_threshold": 16.0,
    "fg_color_mismatch_threshold": 28.0,
    "fg_chroma_mismatch_threshold": 20.0,
    "packaging_score_skip_threshold": 0.65,
    "max_images_per_side": 6,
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
        "palette_lab": _extract_fg_palette_lab(fg_pixels),
        "reason": "OK",
    }


def _extract_fg_palette_lab(fg_pixels: np.ndarray, k: int = 3) -> List[List[float]]:
    """Extracts up to 3 dominant foreground CIELAB colour clusters via scikit-learn KMeans."""
    if fg_pixels.shape[0] < 30:
        return []
    try:
        from sklearn.cluster import KMeans
        step = max(1, fg_pixels.shape[0] // 400)
        sample = fg_pixels[::step][:400]
        n_clust = min(k, sample.shape[0])
        km = KMeans(n_clusters=n_clust, n_init=3, max_iter=40, random_state=42)
        labels = km.fit_predict(sample)
        counts = np.bincount(labels, minlength=n_clust)
        order = np.argsort(-counts)
        return [[round(float(c), 2) for c in km.cluster_centers_[idx]] for idx in order]
    except Exception:
        return []


def compute_foreground_palette_diff(fg_a: Dict[str, Any], fg_b: Dict[str, Any]) -> Optional[float]:
    """Symmetric dominant-colour palette CIELAB distance (exposure-moderated) using K=3 clusters."""
    pa = fg_a.get("palette_lab") or []
    pb = fg_b.get("palette_lab") or []
    if not pa or not pb:
        return None
    dists_a = [
        min(
            float(np.sqrt(((a[0] - b[0]) * 0.45) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2))
            for b in pb
        )
        for a in pa
    ]
    dists_b = [
        min(
            float(np.sqrt(((b[0] - a[0]) * 0.45) ** 2 + (b[1] - a[1]) ** 2 + (b[2] - a[2]) ** 2))
            for a in pa
        )
        for b in pb
    ]
    return round(float((np.mean(dists_a) + np.mean(dists_b)) * 0.5), 2)


def compute_foreground_color_diff(fg_a: Dict[str, Any], fg_b: Dict[str, Any]) -> Optional[float]:
    """Exposure-moderated CIELAB distance between two reliable foregrounds. Returns None if either is unreliable."""
    if not fg_a.get("reliable") or not fg_b.get("reliable"):
        return None
    lab_a = fg_a.get("median_lab")
    lab_b = fg_b.get("median_lab")
    if not lab_a or not lab_b:
        return None
    dl = (float(lab_a[0]) - float(lab_b[0])) * 0.45
    da = float(lab_a[1]) - float(lab_b[1])
    db = float(lab_a[2]) - float(lab_b[2])
    return round(float(np.sqrt(dl * dl + da * da + db * db)), 2)


def compute_foreground_chroma_diff(fg_a: Dict[str, Any], fg_b: Dict[str, Any]) -> Optional[float]:
    """Luminance-invariant chromatic distance (a*, b* only) to distinguish lighting shifts from true colour changes."""
    if not fg_a.get("reliable") or not fg_b.get("reliable"):
        return None
    lab_a = fg_a.get("median_lab")
    lab_b = fg_b.get("median_lab")
    if not lab_a or not lab_b:
        return None
    da = float(lab_a[1]) - float(lab_b[1])
    db = float(lab_a[2]) - float(lab_b[2])
    return round(float(np.sqrt(da * da + db * db)), 2)


def _center_crop_pil(pil_im: Image.Image, ratio: float = 0.72) -> Image.Image:
    w, h = pil_im.size
    if w < 64 or h < 64:
        return pil_im
    cw = max(32, int(round(w * ratio)))
    ch = max(32, int(round(h * ratio)))
    left = (w - cw) // 2
    top = (h - ch) // 2
    return pil_im.crop((left, top, left + cw, top + ch))


def _compute_edge_signature(pil_im: Image.Image) -> np.ndarray:
    """Spatial 2x2 quadrant 16-bin Sobel edge orientation signature (64-d lighting/background-invariant shape & logo layout)."""
    gray = np.array(pil_im.convert("L").resize((96, 96), Image.Resampling.BILINEAR), dtype=np.float32)
    gx = cv2.Sobel(gray, cv2.CV_32F, 1, 0, ksize=3)
    gy = cv2.Sobel(gray, cv2.CV_32F, 0, 1, ksize=3)
    mag = np.sqrt(gx * gx + gy * gy)
    ang = (np.arctan2(gy, gx) + np.pi) * (180.0 / np.pi)
    bins = np.clip((ang / 360.0 * 16).astype(np.int32), 0, 15)
    parts: List[np.ndarray] = []
    for y0, y1 in ((0, 48), (48, 96)):
        for x0, x1 in ((0, 48), (48, 96)):
            q_hist = np.bincount(bins[y0:y1, x0:x1].ravel(), weights=mag[y0:y1, x0:x1].ravel(), minlength=16).astype(np.float32)
            parts.append(q_hist)
    hist = np.concatenate(parts)
    norm = float(np.linalg.norm(hist))
    return hist / norm if norm > 1e-6 else hist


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
    Compares each target (buyer review or marketplace) photo against up to 6 listing photos
    using multi-crop CLIP ViT-B/32 cosine similarity, edge structure, and exposure-aware CIELAB colour.
    Never stores buyer names, never invents images, and never alters trust scores.
    """
    cfg = dict(PROVISIONAL_COMPARATOR_THRESHOLDS)
    if thresholds:
        cfg.update(thresholds)
    max_per_side = int(cfg.get("max_images_per_side", 6))

    listing_slice = (listing_images or [])[:max_per_side]
    target_slice = (target_images or [])[:max_per_side]

    unassessed_base = {
        "status": "UNASSESSED",
        "pairs": [],
        "summary": {
            "total": 0,
            "consistent": 0,
            "minor_differences": 0,
            "visual_mismatch": 0,
            "insufficient_evidence": 0,
            "different": 0,
            "cannot_tell": 0,
        },
        "listing_summary": {"photo_count": 0, "max_sharpness": None, "mean_sharpness": None},
        "target_summary": {"photo_count": 0, "max_sharpness": None, "mean_sharpness": None},
        "thresholds_status": "PROVISIONAL_PENDING_USER_CALIBRATION",
        "zero_penalty_applied": True,
    }

    if not listing_slice or not target_slice:
        return {
            **unassessed_base,
            "listing_summary": _measure_side_sharpness(listing_slice),
            "target_summary": _measure_side_sharpness(target_slice),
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
    for idx, item in enumerate(listing_slice):
        raw_bytes = _decode_bytes_input(item)
        if not raw_bytes:
            continue
        pil_im = _open_upright_rgb(raw_bytes)
        if pil_im is None:
            continue
        try:
            emb_full, _ = engine.extract_embedding(pil_im)
            emb_center, _ = engine.extract_embedding(_center_crop_pil(pil_im, 0.72))
        except Exception:
            continue
        qgate = compute_quality_gate(pil_im)
        fg = extract_foreground_stats(pil_im, cfg)
        edge_sig = _compute_edge_signature(pil_im)
        clf = pkg_clf.classify_bytes(raw_bytes, image_source="LISTING_PHOTO")
        prepared_listings.append({
            "index": idx,
            "image_url": item.get("image_url"),
            "pil": pil_im,
            "emb": emb_full,
            "emb_center": emb_center,
            "edge_sig": edge_sig,
            "quality_gate": qgate,
            "fg": fg,
            "is_packaging": clf.classification_status == "PACKAGING_IMAGE_FOUND" and clf.packaging_score >= float(cfg["packaging_score_skip_threshold"]),
        })

    if not prepared_listings:
        return {**unassessed_base, "note": "No valid listing photos available for comparison (UNASSESSED)."}

    pairs: List[Dict[str, Any]] = []
    consistent_cnt = 0
    minor_diff_cnt = 0
    visual_mismatch_cnt = 0
    insufficient_cnt = 0

    for t_idx, t_item in enumerate(target_slice):
        raw_bytes = _decode_bytes_input(t_item)
        if not raw_bytes:
            insufficient_cnt += 1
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
                "verdict": "Insufficient Evidence",
                "reason": "Photo could not be decoded cleanly.",
            })
            continue

        pil_im = _open_upright_rgb(raw_bytes)
        if pil_im is None:
            insufficient_cnt += 1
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
                "verdict": "Insufficient Evidence",
                "reason": "Unsupported or corrupted image payload.",
            })
            continue

        qgate = compute_quality_gate(pil_im)
        blur_800 = qgate.get("blur_score_fixed_800")
        min_side = qgate.get("resolution_min_side_px") or 0

        try:
            t_emb_full, _ = engine.extract_embedding(pil_im)
            t_emb_center, _ = engine.extract_embedding(_center_crop_pil(pil_im, 0.72))
        except Exception:
            t_emb_full = None
            t_emb_center = None

        t_edge = _compute_edge_signature(pil_im)
        best_listing = None
        best_sim: Optional[float] = None
        best_edge_sim: Optional[float] = None

        if t_emb_full is not None:
            for l_entry in prepared_listings:
                candidates_sim = [
                    float(np.dot(t_emb_full, l_entry["emb"])),
                    float(np.dot(t_emb_full, l_entry["emb_center"])),
                ]
                if t_emb_center is not None:
                    candidates_sim.extend([
                        float(np.dot(t_emb_center, l_entry["emb"])),
                        float(np.dot(t_emb_center, l_entry["emb_center"])),
                    ])
                sim = max(candidates_sim)
                e_sim = float(np.dot(t_edge, l_entry["edge_sig"]))
                # Combined ranking favors semantic CLIP match with edge silhouette support
                if best_sim is None or sim > best_sim:
                    best_sim = sim
                    best_listing = l_entry
                    best_edge_sim = e_sim

        sim_rounded = round(best_sim, 4) if best_sim is not None else None
        target_fg = extract_foreground_stats(pil_im, cfg)
        listing_fg = best_listing["fg"] if best_listing else {"reliable": False}
        fg_ok = bool(target_fg.get("reliable") and listing_fg.get("reliable"))
        color_diff = compute_foreground_color_diff(listing_fg, target_fg) if fg_ok else None
        chroma_diff = compute_foreground_chroma_diff(listing_fg, target_fg) if fg_ok else None
        palette_diff = compute_foreground_palette_diff(listing_fg, target_fg) if fg_ok else None

        clf = pkg_clf.classify_bytes(raw_bytes, image_source="TARGET_PHOTO")
        target_is_packaging = (
            clf.classification_status == "PACKAGING_IMAGE_FOUND"
            and clf.packaging_score >= float(cfg["packaging_score_skip_threshold"])
        )

        sim_pct_int = round(best_sim * 100) if best_sim is not None else None
        is_uniform_closeup = target_fg.get("reason") == "UNIFORM_FRAME_NO_FOREGROUND"

        if min_side < int(cfg["min_side_px"]) or (blur_800 is not None and float(blur_800) < float(cfg["blur_min_fixed_800"])):
            verdict = "Insufficient Evidence"
            reason = "Image resolution or clarity is insufficient for a reliable comparison."
        elif target_is_packaging and best_listing is not None and not best_listing["is_packaging"]:
            verdict = "Insufficient Evidence"
            reason = "Packaging-only photo; product inside cannot be visually compared."
        elif is_uniform_closeup and (best_sim is None or best_sim < 0.72):
            verdict = "Insufficient Evidence"
            reason = "Close-up framing lacks identifiable product structure for comparison."
        elif best_sim is None:
            verdict = "Insufficient Evidence"
            reason = "Visual embedding features could not be extracted reliably."
        elif best_sim < float(cfg["clip_minor_diff_min"]):
            verdict = "Visual Mismatch"
            reason = f"The buyer photo appears to show a different product design or visual appearance (CLIP {sim_pct_int}%)."
        elif best_sim < float(cfg["clip_consistent_min"]):
            # Moderate CLIP similarity (different angle / real-world background / close-up angle): check chromatic mismatch
            if fg_ok and chroma_diff is not None and color_diff is not None and color_diff >= float(cfg["fg_color_mismatch_threshold"]) and chroma_diff >= float(cfg["fg_chroma_mismatch_threshold"]):
                verdict = "Visual Mismatch"
                reason = (
                    f"Visible design and colour differences detected (CLIP {sim_pct_int}%, ΔE {color_diff:.1f})."
                    if buyer_variant_known
                    else f"Visible design and colour differences detected (CLIP {sim_pct_int}%, ΔE {color_diff:.1f}); may be a different variant."
                )
            else:
                verdict = "Minor Differences"
                reason = f"Camera angle or background differs, while product shape and branding cues align (CLIP {sim_pct_int}%)."
        else:
            # Strong structural/design alignment (CLIP >= clip_consistent_min)
            if not fg_ok or color_diff is None:
                verdict = "Minor Differences"
                reason = f"Product shape and design align (CLIP {sim_pct_int}%); background or framing prevented exact colour measurement."
            elif color_diff >= float(cfg["fg_color_mismatch_threshold"]) and (chroma_diff is not None and chroma_diff >= float(cfg["fg_chroma_mismatch_threshold"])):
                verdict = "Visual Mismatch"
                reason = (
                    f"Visible foreground colour difference (ΔE {color_diff:.1f}) on matching product view."
                    if buyer_variant_known
                    else f"Visible foreground colour difference (ΔE {color_diff:.1f}) on matching product view; may be a different variant."
                )
            elif color_diff >= float(cfg["fg_color_minor_threshold"]) or (chroma_diff is not None and chroma_diff >= 12.0):
                verdict = "Minor Differences"
                reason = f"Colour differences may be caused by lighting conditions or white balance (CLIP {sim_pct_int}%, ΔE {color_diff:.1f})."
            else:
                verdict = "Consistent"
                reason = f"Product shape, design, and appearance show clear visual agreement (CLIP {sim_pct_int}%, ΔE {color_diff:.1f})."

        if verdict == "Consistent":
            consistent_cnt += 1
        elif verdict == "Minor Differences":
            minor_diff_cnt += 1
        elif verdict == "Visual Mismatch":
            visual_mismatch_cnt += 1
        else:
            insufficient_cnt += 1

        pairs.append({
            "target_index": t_idx,
            "target_image_url": t_item.get("image_url"),
            "target_source": t_item.get("target_source"),
            "best_listing_index": best_listing["index"] if best_listing else None,
            "best_listing_image_url": best_listing["image_url"] if best_listing else None,
            "best_listing_blur_score": best_listing["quality_gate"].get("blur_score_fixed_800") if best_listing else None,
            "clip_similarity": sim_rounded,
            "structural_similarity": round(best_edge_sim, 4) if best_edge_sim is not None else None,
            "palette_color_diff": palette_diff,
            "foreground_color_diff": color_diff,
            "foreground_chroma_diff": chroma_diff,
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
            "minor_differences": minor_diff_cnt,
            "visual_mismatch": visual_mismatch_cnt,
            "insufficient_evidence": insufficient_cnt,
            "different": visual_mismatch_cnt,
            "cannot_tell": insufficient_cnt,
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
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    if hasattr(sys.stderr, "reconfigure"):
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")

    parser = argparse.ArgumentParser(description="Pairwise Listing vs Buyer Photo Comparator")
    parser.add_argument("--input-json", type=str, required=True, help="JSON file with listing_images, target_images, buyer_variant_known")
    args = parser.parse_args()

    payload = json.loads(Path(args.input_json).read_text(encoding="utf-8"))
    res = compare_image_sets(
        listing_images=payload.get("listing_images") or [],
        target_images=payload.get("target_images") or [],
        buyer_variant_known=bool(payload.get("buyer_variant_known", False)),
    )
    print(json.dumps(res, ensure_ascii=True))


if __name__ == "__main__":
    main()
