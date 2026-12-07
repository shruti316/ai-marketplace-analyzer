"""
Cross-Platform RapidOCR ONNX Runtime Engine with WinRT OCR Fallback (Milestone 4.3 — Workstream B).

Architecture:
1. Primary Engine: RapidOCR ONNX Runtime (CPUExecutionProvider) — Linux & Windows compatible.
   - Text Detector: PP-OCRv4 (ch_PP-OCRv4_det_infer.onnx)
   - Orientation Classifier: ch_ppocr_mobile_v2.0_cls_infer.onnx + 90°/270° orientation recovery
   - Bilingual Recognition Heads:
     * English: en_PP-OCRv5_mobile_rec (supports '₹', Latin, digits, punctuation)
     * Hindi/Devanagari: devanagari_PP-OCRv3_mobile_rec (supports Devanagari + digits + basic Latin)
2. Fallback Engine: Windows Native WinRT OCR (winocr) where supported.
3. Explicit Failure Provenance: Never fabricates text when engines fail or are absent.
"""

import datetime
import hashlib
import io
import os
import platform
import re
import time
import unicodedata
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import cv2
import numpy as np
from PIL import Image, ImageOps


PROJECT_ROOT = Path(__file__).resolve().parents[2]
RAPIDOCR_MODELS_DIR = PROJECT_ROOT / "models" / "rapidocr" / "languages"
EN_REC_MODEL = RAPIDOCR_MODELS_DIR / "english" / "rec.onnx"
EN_REC_DICT = RAPIDOCR_MODELS_DIR / "english" / "dict.txt"
HI_V5_REC_MODEL = RAPIDOCR_MODELS_DIR / "devanagari_v5" / "rec.onnx"
HI_V5_REC_DICT = RAPIDOCR_MODELS_DIR / "devanagari_v5" / "dict.txt"
HI_REC_MODEL = RAPIDOCR_MODELS_DIR / "hindi" / "rec.onnx"
HI_REC_DICT = RAPIDOCR_MODELS_DIR / "hindi" / "dict.txt"

DEVANAGARI_RE = re.compile(r"[\u0900-\u097F]")
ALNUM_RE = re.compile(r"[A-Za-z0-9\u0900-\u097F]")


@dataclass
class OCRLineResult:
    text: str
    confidence: float
    bbox: List[float]  # [x, y, w, h]
    polygon: List[List[float]]
    script_detected: str  # 'Latin' | 'Devanagari' | 'Mixed'
    line_id: Optional[str] = None
    norm_bbox: Optional[List[float]] = None
    norm_polygon: Optional[List[List[float]]] = None


@dataclass
class EngineExecutionProvenance:
    ocr_engine: str  # 'RAPIDOCR_ONNX_CPU' | 'WINRT_WINOCR' | 'OCR_UNAVAILABLE'
    ocr_model_version: str
    inference_status: str  # 'SUCCESS' | 'NO_TEXT_DETECTED' | 'FALLBACK_WINRT' | 'OCR_FAILED' | 'OCR_ENGINE_UNAVAILABLE'
    fallback_applied: bool
    fallback_reason: Optional[str]
    execution_time_ms: float
    orientation_recovered_deg: int
    preprocessing_applied: List[str]
    supported_scripts: List[str]
    winrt_installed_languages: Optional[List[str]] = None
    stage_timings_ms: Optional[Dict[str, Any]] = None
    confidence_calibrated: bool = False
    confidence_calibration_status: str = "UNCALIBRATED_HEURISTIC_CTC_SCORE"


class PackagingOCRPreprocessor:
    """Image enhancement utilities for low-res, glare-heavy, and blurred packaging photos."""

    @staticmethod
    def preprocess(
        bgr_img: np.ndarray,
        apply_clahe: bool = True,
        upscale_small: bool = True,
        apply_sharpen: bool = False,
        apply_denoise_contrast: bool = False,
    ) -> Tuple[np.ndarray, float, List[str]]:
        ops: List[str] = []
        scale = 1.0
        img = bgr_img.copy()

        h, w = img.shape[:2]
        if max(h, w) > 1600:
            scale = 1600.0 / float(max(h, w))
            img = cv2.resize(img, (max(1, int(w * scale)), max(1, int(h * scale))), interpolation=cv2.INTER_AREA)
            ops.append("BOUNDED_DOWNSCALE_1600PX")
        elif upscale_small and min(h, w) < 640 and max(h, w) <= 1100:
            scale = min(2.0, 1600.0 / float(max(1, max(h, w))))
            img = cv2.resize(img, (max(1, int(w * scale)), max(1, int(h * scale))), interpolation=cv2.INTER_CUBIC)
            ops.append("BICUBIC_UPSCALE_2X")

        if apply_denoise_contrast:
            img = cv2.bilateralFilter(img, d=5, sigmaColor=40, sigmaSpace=40)
            ops.append("BILATERAL_DENOISE")

        if apply_clahe:
            # Selective LAB L-channel CLAHE only for low-contrast or underexposed images so crisp or
            # slightly blurred date stamps (e.g. '18/03/25') do not suffer stroke overshoot.
            lab = cv2.cvtColor(img, cv2.COLOR_BGR2LAB)
            l_ch, a_ch, b_ch = cv2.split(lab)
            l_std = float(np.std(l_ch))
            l_mean = float(np.mean(l_ch))
            if apply_denoise_contrast or l_std < 48.0 or l_mean < 105.0:
                clip = 2.2 if apply_denoise_contrast else 1.5
                clahe = cv2.createCLAHE(clipLimit=clip, tileGridSize=(8, 8))
                l_eq = clahe.apply(l_ch)
                img = cv2.cvtColor(cv2.merge((l_eq, a_ch, b_ch)), cv2.COLOR_LAB2BGR)
                ops.append("ADAPTIVE_LAB_CLAHE_STRONG" if apply_denoise_contrast else "ADAPTIVE_LAB_CLAHE_1.5")

        if apply_sharpen:
            blurred = cv2.GaussianBlur(img, (0, 0), sigmaX=1.2)
            img = cv2.addWeighted(img, 1.45, blurred, -0.45, 0)
            ops.append("UNSHARP_MASK_1.45")

        return img, scale, ops


class DualScriptRapidOCREngine:
    """
    Production OCR engine preferring RapidOCR ONNX Runtime (English + Devanagari)
    with Windows WinRT OCR fallback and strict zero-fabrication provenance.
    """

    _instance: Optional["DualScriptRapidOCREngine"] = None

    def __init__(self):
        self._rapidocr_available = False
        self._rapidocr_error: Optional[str] = None
        self._en_ocr = None
        self._hi_ocr = None
        self._hi_model_tag = "none"
        self._winocr = None
        self._winocr_available = False
        self._winocr_langs: List[str] = []
        self._init_engines()

    @classmethod
    def get_instance(cls) -> "DualScriptRapidOCREngine":
        if cls._instance is None:
            cls._instance = cls()
        return cls._instance

    def _init_engines(self):
        # 1. Initialize RapidOCR ONNX Runtime
        try:
            from rapidocr_onnxruntime import RapidOCR

            en_kwargs: Dict[str, Any] = {"use_det": True, "use_cls": True, "use_rec": True}
            if EN_REC_MODEL.exists() and EN_REC_DICT.exists():
                en_kwargs["rec_model_path"] = str(EN_REC_MODEL)
                en_kwargs["rec_keys_path"] = str(EN_REC_DICT)
            self._en_ocr = RapidOCR(**en_kwargs)

            if HI_V5_REC_MODEL.exists() and HI_V5_REC_DICT.exists():
                self._hi_ocr = RapidOCR(
                    rec_model_path=str(HI_V5_REC_MODEL),
                    rec_keys_path=str(HI_V5_REC_DICT),
                    rec_img_shape=[3, 48, 320],
                    use_det=False,
                    use_cls=False,
                    use_rec=True,
                )
                self._hi_model_tag = "devanagari_rec_v5"
            elif HI_REC_MODEL.exists() and HI_REC_DICT.exists():
                self._hi_ocr = RapidOCR(
                    rec_model_path=str(HI_REC_MODEL),
                    rec_keys_path=str(HI_REC_DICT),
                    rec_img_shape=[3, 48, 320],
                    use_det=False,
                    use_cls=False,
                    use_rec=True,
                )
                self._hi_model_tag = "hi_PP-OCRv3"
            self._rapidocr_available = True
        except Exception as e:
            self._rapidocr_available = False
            self._rapidocr_error = str(e)

        # 2. Probe Windows Native WinRT OCR fallback
        try:
            if platform.system().lower() == "windows":
                import winocr
                from winocr import OcrEngine

                self._winocr = winocr
                self._winocr_langs = [l.language_tag for l in OcrEngine.available_recognizer_languages]
                self._winocr_available = len(self._winocr_langs) > 0
        except Exception:
            self._winocr_available = False

    @staticmethod
    def _detect_script(text: str) -> str:
        has_dev = bool(DEVANAGARI_RE.search(text))
        has_lat = bool(re.search(r"[A-Za-z]", text))
        if has_dev and has_lat:
            return "Mixed"
        if has_dev:
            return "Devanagari"
        return "Latin"

    def _run_rapidocr_single_orientation(
        self,
        bgr_img: np.ndarray,
        language_mode: str = "auto",
        skip_rec_if_sideways: bool = False,
    ) -> Tuple[List[OCRLineResult], float, Dict[str, Any]]:
        """Runs PP-OCRv4 det + cls once, then selects best recognition across EN and HI heads."""
        assert self._en_ocr is not None
        raw_h, raw_w = bgr_img.shape[:2]
        op_record: Dict[str, Any] = {}
        t_det0 = time.perf_counter()
        img, ratio_h, ratio_w = self._en_ocr.preprocess(bgr_img)
        op_record["preprocess"] = {"ratio_h": ratio_h, "ratio_w": ratio_w}

        img, op_record = self._en_ocr.maybe_add_letterbox(img, op_record)
        dt_boxes, _ = self._en_ocr.auto_text_det(img)
        det_ms = (time.perf_counter() - t_det0) * 1000.0
        if dt_boxes is None or len(dt_boxes) == 0:
            return [], 0.0, {"det_ms": round(det_ms, 2), "cls_ms": 0.0, "en_rec_ms": 0.0, "hi_rec_ms": 0.0, "sideways_det": False, "det_count": 0}

        det_count = len(dt_boxes)
        # Geometry check right after det: if >=72% of detected boxes are rotated 90 deg sideways,
        # defer expensive cls/rec until the image itself is rotated upright.
        if skip_rec_if_sideways and det_count >= 5:
            det_vert = sum(
                1 for b in dt_boxes
                if (max(pt[1] for pt in b) - min(pt[1] for pt in b)) > (max(pt[0] for pt in b) - min(pt[0] for pt in b)) * 1.45
            )
            if (det_vert / det_count) >= 0.72:
                return [], 0.0, {"det_ms": round(det_ms, 2), "cls_ms": 0.0, "en_rec_ms": 0.0, "hi_rec_ms": 0.0, "sideways_det": True, "det_count": det_count}

        t_cls0 = time.perf_counter()
        raw_crops = self._en_ocr.get_crop_img_list(img, dt_boxes)
        crops, cls_res, _ = self._en_ocr.text_cls([c.copy() for c in raw_crops])
        cls_ms = (time.perf_counter() - t_cls0) * 1000.0

        t_en0 = time.perf_counter()
        en_rec_res, _ = self._en_ocr.text_rec(crops, False)

        # Devanagari shirorekha false-180 guard: ch_ppocr_mobile_v2.0_cls occasionally flips upright
        # Devanagari headlines 180 deg upside down because the top bar mimics an underline. Re-check any
        # crop flagged '180' in unflipped 0-deg orientation so Devanagari & upright text are preserved.
        flipped_180_idx = [
            i for i in range(len(cls_res or []))
            if str(cls_res[i][0]) == "180" and i < len(raw_crops)
        ]
        raw_en_map: Dict[int, Tuple[str, float]] = {}
        if flipped_180_idx:
            sub_raw = [raw_crops[i] for i in flipped_180_idx]
            sub_raw_en, _ = self._en_ocr.text_rec(sub_raw, False)
            if sub_raw_en:
                for orig_i, r_item in zip(flipped_180_idx, sub_raw_en):
                    raw_en_map[orig_i] = (str(r_item[0]).strip(), float(r_item[1]))
        en_rec_ms = (time.perf_counter() - t_en0) * 1000.0

        t_hi0 = time.perf_counter()
        hi_idx_map: Dict[int, Tuple[str, float]] = {}
        raw_hi_map: Dict[int, Tuple[str, float]] = {}
        if self._hi_ocr is not None:
            if language_mode == "hi":
                hi_rec_res, _ = self._hi_ocr.text_rec(crops, False)
                if hi_rec_res:
                    for i, item in enumerate(hi_rec_res):
                        hi_idx_map[i] = (str(item[0]).strip(), float(item[1]))
            elif language_mode in ("auto", "mixed"):
                # Selective bilingual pass: run Devanagari head on uncertain crops (EN conf < 0.90)
                # plus any crop flipped 180 deg by cls (so unflipped 0-deg Devanagari can win cleanly).
                uncertain_set = {
                    i for i in range(len(crops))
                    if not en_rec_res or i >= len(en_rec_res) or float(en_rec_res[i][1]) < 0.90
                } | set(flipped_180_idx)
                uncertain_indices = sorted(uncertain_set)
                if uncertain_indices:
                    sub_crops = [crops[i] for i in uncertain_indices]
                    sub_res, _ = self._hi_ocr.text_rec(sub_crops, False)
                    if sub_res:
                        for orig_i, item in zip(uncertain_indices, sub_res):
                            hi_idx_map[orig_i] = (str(item[0]).strip(), float(item[1]))
            if flipped_180_idx:
                sub_raw_hi, _ = self._hi_ocr.text_rec([raw_crops[i] for i in flipped_180_idx], False)
                if sub_raw_hi:
                    for orig_i, item in zip(flipped_180_idx, sub_raw_hi):
                        raw_hi_map[orig_i] = (str(item[0]).strip(), float(item[1]))
        hi_rec_ms = (time.perf_counter() - t_hi0) * 1000.0

        orig_boxes = self._en_ocr._get_origin_points(dt_boxes, op_record, raw_h, raw_w)

        def _pick_script_for_crop(et: str, ec: float, ht: str, hc: float) -> Tuple[str, float]:
            ct, cc = et, ec
            if language_mode == "hi" and ht:
                ct, cc = ht, hc
            elif language_mode in ("auto", "mixed") and ht:
                hdev = len(DEVANAGARI_RE.findall(ht))
                if hdev >= 2 and hc >= 0.50 and (ec < 0.90 or hc >= ec - 0.05):
                    ct, cc = ht, hc
                elif hdev >= 1 and hc >= 0.68 and ec < 0.84:
                    ct, cc = ht, hc
            return ct, cc

        lines: List[OCRLineResult] = []
        vertical_boxes = 0
        for idx, box in enumerate(orig_boxes):
            en_txt, en_conf = ("", 0.0)
            if en_rec_res and idx < len(en_rec_res):
                en_txt = str(en_rec_res[idx][0]).strip()
                en_conf = float(en_rec_res[idx][1])

            hi_txt, hi_conf = hi_idx_map.get(idx, ("", 0.0))
            chosen_txt, chosen_conf = _pick_script_for_crop(en_txt, en_conf, hi_txt, hi_conf)

            # Check unflipped 0-deg candidate if cls flipped 180 deg
            if idx in raw_en_map or idx in raw_hi_map:
                r_en_t, r_en_c = raw_en_map.get(idx, ("", 0.0))
                r_hi_t, r_hi_c = raw_hi_map.get(idx, ("", 0.0))
                raw_txt, raw_conf = _pick_script_for_crop(r_en_t, r_en_c, r_hi_t, r_hi_c)
                raw_dev = len(DEVANAGARI_RE.findall(raw_txt))
                cur_dev = len(DEVANAGARI_RE.findall(chosen_txt))
                if raw_txt and (
                    (raw_dev >= 2 and raw_conf >= 0.52 and cur_dev == 0)
                    or (raw_conf > chosen_conf + 0.06 and len(raw_txt) >= 2)
                ):
                    chosen_txt, chosen_conf = raw_txt, raw_conf

            if not chosen_txt or chosen_conf < 0.30 or not ALNUM_RE.search(chosen_txt):
                continue

            xs = [float(pt[0]) for pt in box]
            ys = [float(pt[1]) for pt in box]
            bw = max(0.0, max(xs) - min(xs))
            bh = max(0.0, max(ys) - min(ys))
            if bh > bw * 1.45 and len(chosen_txt) >= 3:
                vertical_boxes += 1

            lines.append(
                OCRLineResult(
                    text=unicodedata.normalize("NFC", chosen_txt),
                    confidence=round(chosen_conf, 4),
                    bbox=[round(min(xs), 1), round(min(ys), 1), round(bw, 1), round(bh, 1)],
                    polygon=[[round(float(p[0]), 1), round(float(p[1]), 1)] for p in box],
                    script_detected=self._detect_script(chosen_txt),
                )
            )

        # Quality score for orientation selection: favors readable chars * conf and penalizes vertical sideways boxes
        quality_score = sum(len(l.text) * l.confidence for l in lines)
        if lines and (vertical_boxes / len(lines)) > 0.45:
            quality_score *= 0.4
        stage_ms = {
            "det_ms": round(det_ms, 2),
            "cls_ms": round(cls_ms, 2),
            "en_rec_ms": round(en_rec_ms, 2),
            "hi_rec_ms": round(hi_rec_ms, 2),
            "det_count": det_count,
        }
        return lines, quality_score, stage_ms

    def _run_rapidocr(
        self,
        bgr_img: np.ndarray,
        language_mode: str = "auto",
        preprocess: bool = True,
        try_rotations: bool = True,
    ) -> Tuple[List[OCRLineResult], int, List[str], Dict[str, Any]]:
        t_pre0 = time.perf_counter()
        proc_img, scale, ops = PackagingOCRPreprocessor.preprocess(
            bgr_img, apply_clahe=preprocess, upscale_small=preprocess
        )
        preprocess_ms = (time.perf_counter() - t_pre0) * 1000.0

        best_lines, best_score, best_stages = self._run_rapidocr_single_orientation(
            proc_img, language_mode=language_mode, skip_rec_if_sideways=try_rotations
        )
        best_angle = 0

        # Targeted orientation recovery with early-stop to eliminate unnecessary 3x full re-runs
        t_ori0 = time.perf_counter()
        ori_passes = 0
        mean_conf = float(np.mean([l.confidence for l in best_lines])) if best_lines else 0.0
        vertical_count = sum(1 for l in best_lines if l.bbox[3] > l.bbox[2] * 1.45 and len(l.text) >= 3)
        vertical_ratio = (vertical_count / len(best_lines)) if best_lines else 0.0

        need_sideways = bool(best_stages.get("sideways_det")) or vertical_ratio > 0.35
        has_det_boxes = int(best_stages.get("det_count", 0)) > 0
        need_low_yield = has_det_boxes and (len(best_lines) < 3 or mean_conf < 0.72 or best_score < 22.0)
        if try_rotations and (need_sideways or need_low_yield):
            rot_plan = (
                [(270, cv2.ROTATE_90_COUNTERCLOCKWISE), (90, cv2.ROTATE_90_CLOCKWISE)]
                if need_sideways
                else [(180, cv2.ROTATE_180), (270, cv2.ROTATE_90_COUNTERCLOCKWISE), (90, cv2.ROTATE_90_CLOCKWISE)]
            )
            for angle, rot_code in rot_plan:
                ori_passes += 1
                rot_img = cv2.rotate(proc_img, rot_code)
                cand_lines, cand_score, cand_stages = self._run_rapidocr_single_orientation(rot_img, language_mode=language_mode)
                cand_mean_conf = float(np.mean([l.confidence for l in cand_lines])) if cand_lines else 0.0
                cand_vert_cnt = sum(1 for l in cand_lines if l.bbox[3] > l.bbox[2] * 1.45 and len(l.text) >= 3)
                cand_vert_ratio = (cand_vert_cnt / len(cand_lines)) if cand_lines else 0.0
                if cand_score > best_score * 1.12 and (len(best_lines) == 0 or len(cand_lines) >= max(1, int(len(best_lines) * 0.75))):
                    best_lines, best_score, best_angle, best_stages = cand_lines, cand_score, angle, cand_stages
                    # Early-stop as soon as upright horizontal high-confidence layout is confirmed
                    if cand_vert_ratio < 0.20 and cand_mean_conf >= 0.84 and len(cand_lines) >= 3:
                        break
        if best_stages.get("sideways_det") and len(best_lines) == 0:
            best_lines, best_score, best_stages = self._run_rapidocr_single_orientation(proc_img, language_mode=language_mode, skip_rec_if_sideways=False)

        # Sub-region mixed-orientation strip recovery (handles horizontal pouches containing
        # a rotated vertical MRP/batch/FSSAI strip without extra full-image passes).
        vert_idxs = [i for i, l in enumerate(best_lines) if l.bbox[3] > l.bbox[2] * 1.45 and len(l.text) >= 2]
        if try_rotations and 2 <= len(vert_idxs) < max(3, int(len(best_lines) * 0.55)):
            best_lines = self._recover_vertical_strip_rois(proc_img, best_lines, vert_idxs, language_mode=language_mode)

        # Low-yield / faint print fallback: single fast unsharp-mask contrast pass; bilateral+CLAHE only if partial text was spotted
        if preprocess and (len(best_lines) < 3 or (best_lines and float(np.mean([l.confidence for l in best_lines])) < 0.68)):
            sharp_img, _, sharp_ops = PackagingOCRPreprocessor.preprocess(
                bgr_img, apply_clahe=True, upscale_small=True, apply_sharpen=True
            )
            if best_angle != 0:
                rot_map = {90: cv2.ROTATE_90_CLOCKWISE, 180: cv2.ROTATE_180, 270: cv2.ROTATE_90_COUNTERCLOCKWISE}
                if best_angle in rot_map:
                    sharp_img = cv2.rotate(sharp_img, rot_map[best_angle])
            s_lines, s_score, s_stages = self._run_rapidocr_single_orientation(
                sharp_img, language_mode=language_mode, skip_rec_if_sideways=False
            )
            if s_score > best_score * 1.12 and len(s_lines) >= len(best_lines):
                best_lines, best_score, best_stages = s_lines, s_score, s_stages
                ops = list(dict.fromkeys([*ops, *sharp_ops]))

            if 1 <= len(best_lines) < 3:
                denoise_img, _, denoise_ops = PackagingOCRPreprocessor.preprocess(
                    bgr_img, apply_clahe=True, upscale_small=True, apply_sharpen=True, apply_denoise_contrast=True
                )
                if best_angle != 0:
                    rot_map = {90: cv2.ROTATE_90_CLOCKWISE, 180: cv2.ROTATE_180, 270: cv2.ROTATE_90_COUNTERCLOCKWISE}
                    if best_angle in rot_map:
                        denoise_img = cv2.rotate(denoise_img, rot_map[best_angle])
                d_lines, d_score, d_stages = self._run_rapidocr_single_orientation(
                    denoise_img, language_mode=language_mode, skip_rec_if_sideways=False
                )
                if d_score > best_score * 1.10 and len(d_lines) > len(best_lines):
                    best_lines, best_score, best_stages = d_lines, d_score, d_stages
                    ops = list(dict.fromkeys([*ops, *denoise_ops]))

        ori_ms = (time.perf_counter() - t_ori0) * 1000.0

        # Map rotated full-image box/polygon coordinates back to upright proc_img coordinates before unscaling
        proc_h, proc_w = proc_img.shape[:2]
        if best_angle != 0 and best_lines:
            best_lines = self._invert_full_image_rotation(best_lines, best_angle, proc_w, proc_h)

        # Rescale bounding boxes back to original EXIF-transposed image coordinates if upscaled/downscaled
        if scale != 1.0:
            for l in best_lines:
                l.bbox = [round(v / scale, 1) for v in l.bbox]
                l.polygon = [[round(pt[0] / scale, 1), round(pt[1] / scale, 1)] for pt in l.polygon]

        # Spatial reading-order sort: group boxes sharing vertical overlap into visual rows, then sort left-to-right
        best_lines = self._sort_lines_spatial_rows(best_lines)
        stage_summary: Dict[str, Any] = {
            "preprocess_ms": round(preprocess_ms, 2),
            "det_ms": best_stages["det_ms"],
            "cls_ms": best_stages["cls_ms"],
            "en_rec_ms": best_stages["en_rec_ms"],
            "hi_rec_ms": best_stages["hi_rec_ms"],
            "orientation_recovery_ms": round(ori_ms, 2),
            "orientation_passes": ori_passes,
        }
        return best_lines, best_angle, ops, stage_summary

    @staticmethod
    def invert_rotation_point(rx: float, ry: float, angle: int, proc_w: int, proc_h: int) -> Tuple[float, float]:
        """Maps a point from cv2.rotate(..., angle) image back to upright (proc_w x proc_h) coordinates."""
        if angle == 90:
            return (float(ry), float(proc_h - 1 - rx))
        if angle == 180:
            return (float(proc_w - 1 - rx), float(proc_h - 1 - ry))
        if angle == 270:
            return (float(proc_w - 1 - ry), float(rx))
        return (float(rx), float(ry))

    @classmethod
    def _invert_full_image_rotation(
        cls,
        lines: List[OCRLineResult],
        angle: int,
        proc_w: int,
        proc_h: int,
    ) -> List[OCRLineResult]:
        if angle == 0 or not lines:
            return lines
        mapped: List[OCRLineResult] = []
        for ln in lines:
            pts = ln.polygon if ln.polygon else [
                [ln.bbox[0], ln.bbox[1]],
                [ln.bbox[0] + ln.bbox[2], ln.bbox[1]],
                [ln.bbox[0] + ln.bbox[2], ln.bbox[1] + ln.bbox[3]],
                [ln.bbox[0], ln.bbox[1] + ln.bbox[3]],
            ]
            new_poly: List[List[float]] = []
            for rx, ry in pts:
                ox, oy = cls.invert_rotation_point(rx, ry, angle, proc_w, proc_h)
                new_poly.append([round(ox, 1), round(oy, 1)])
            xs = [p[0] for p in new_poly]
            ys = [p[1] for p in new_poly]
            new_bbox = [
                round(min(xs), 1),
                round(min(ys), 1),
                round(max(xs) - min(xs), 1),
                round(max(ys) - min(ys), 1),
            ]
            mapped.append(
                OCRLineResult(
                    text=ln.text,
                    confidence=ln.confidence,
                    bbox=new_bbox,
                    polygon=new_poly,
                    script_detected=ln.script_detected,
                )
            )
        return mapped

    @staticmethod
    def _sort_lines_spatial_rows(lines: List[OCRLineResult]) -> List[OCRLineResult]:
        if not lines:
            return []
        ordered_y = sorted(lines, key=lambda l: (l.bbox[1] + l.bbox[3] * 0.5))
        rows: List[List[OCRLineResult]] = []
        for ln in ordered_y:
            cy = ln.bbox[1] + ln.bbox[3] * 0.5
            placed = False
            for r in rows:
                r_cy = float(np.mean([x.bbox[1] + x.bbox[3] * 0.5 for x in r]))
                r_h = float(np.mean([x.bbox[3] for x in r]))
                tol = max(10.0, 0.55 * min(max(1.0, ln.bbox[3]), max(1.0, r_h)))
                if abs(cy - r_cy) <= tol:
                    r.append(ln)
                    placed = True
                    break
            if not placed:
                rows.append([ln])
        rows.sort(key=lambda r: min(x.bbox[1] for x in r))
        out: List[OCRLineResult] = []
        for r in rows:
            r.sort(key=lambda x: x.bbox[0])
            out.extend(r)
        return out

    def _recover_vertical_strip_rois(
        self,
        proc_img: np.ndarray,
        lines: List[OCRLineResult],
        vert_idxs: List[int],
        language_mode: str = "auto",
    ) -> List[OCRLineResult]:
        """Clusters minority sideways boxes into compact strip ROIs and recovers upright 90/270 text."""
        ih, iw = proc_img.shape[:2]
        # Cluster vertical boxes that sit within x-distance <= max(90, 0.14*iw)
        clusters: List[List[int]] = []
        for vi in sorted(vert_idxs, key=lambda idx: lines[idx].bbox[0]):
            bx = lines[vi].bbox[0] + lines[vi].bbox[2] * 0.5
            merged = False
            for cl in clusters:
                cx = float(np.mean([lines[k].bbox[0] + lines[k].bbox[2] * 0.5 for k in cl]))
                if abs(bx - cx) <= max(90.0, 0.14 * iw):
                    cl.append(vi)
                    merged = True
                    break
            if not merged:
                clusters.append([vi])

        drop_indices: set[int] = set()
        recovered_lines: List[OCRLineResult] = []
        pad_x = max(36, int(0.05 * iw))
        pad_y = max(36, int(0.05 * ih))

        for cl in clusters[:2]:
            if len(cl) < 2:
                continue
            x1 = max(0, int(min(lines[k].bbox[0] for k in cl)) - pad_x)
            y1 = max(0, int(min(lines[k].bbox[1] for k in cl)) - pad_y)
            x2 = min(iw, int(max(lines[k].bbox[0] + lines[k].bbox[2] for k in cl)) + pad_x)
            y2 = min(ih, int(max(lines[k].bbox[1] + lines[k].bbox[3] for k in cl)) + pad_y)
            sw, sh = x2 - x1, y2 - y1
            if sw < 28 or sh < 60:
                continue
            roi = proc_img[y1:y2, x1:x2]

            best_ang = None
            best_cands: List[OCRLineResult] = []
            best_sc = sum(len(lines[k].text) * lines[k].confidence for k in cl) * 0.85
            for ang, rot_code in [(90, cv2.ROTATE_90_CLOCKWISE), (270, cv2.ROTATE_90_COUNTERCLOCKWISE)]:
                r_img = cv2.rotate(roi, rot_code)
                cands, _, _ = self._run_rapidocr_single_orientation(r_img, language_mode=language_mode, skip_rec_if_sideways=False)
                # Penalize upside-down inverted numeric artifacts ('9002/90/', trailing '/') and reward readable forward text
                horiz_cands = [c for c in cands if c.bbox[2] >= c.bbox[3] * 1.05]
                inv_pen = sum(12.0 for c in horiz_cands if re.search(r"9002/|/\d{4}\b|\b\d{4}/\d{2}/", c.text))
                sc = sum(len(c.text) * c.confidence for c in horiz_cands) - inv_pen
                if len(horiz_cands) >= 2 and sc > best_sc:
                    best_sc = sc
                    best_ang = ang
                    best_cands = horiz_cands

            if best_ang is not None and best_cands:
                drop_indices.update(cl)
                for c in best_cands:
                    new_poly: List[List[float]] = []
                    for rx, ry in (c.polygon or []):
                        if best_ang == 90:
                            ox = ry + x1
                            oy = (sh - 1 - rx) + y1
                        else:  # 270 (90 CCW)
                            ox = (sw - 1 - ry) + x1
                            oy = rx + y1
                        new_poly.append([round(float(ox), 1), round(float(oy), 1)])
                    if new_poly:
                        xs = [p[0] for p in new_poly]
                        ys = [p[1] for p in new_poly]
                        nb = [round(min(xs), 1), round(min(ys), 1), round(max(xs) - min(xs), 1), round(max(ys) - min(ys), 1)]
                    else:
                        nb = c.bbox
                    recovered_lines.append(
                        OCRLineResult(
                            text=c.text,
                            confidence=c.confidence,
                            bbox=nb,
                            polygon=new_poly,
                            script_detected=c.script_detected,
                        )
                    )

        if not drop_indices:
            return lines
        kept = [ln for i, ln in enumerate(lines) if i not in drop_indices]
        return kept + recovered_lines

    def _run_winrt(self, bgr_img: np.ndarray, preprocess: bool = True) -> Tuple[List[OCRLineResult], List[str]]:
        assert self._winocr is not None
        proc_img, scale, ops = PackagingOCRPreprocessor.preprocess(
            bgr_img, apply_clahe=preprocess, upscale_small=preprocess
        )
        rgb = cv2.cvtColor(proc_img, cv2.COLOR_BGR2RGB)
        pil_img = Image.fromarray(rgb)

        lang = "en-US" if "en-US" in self._winocr_langs else (self._winocr_langs[0] if self._winocr_langs else "en")
        res = self._winocr.recognize_pil_sync(pil_img, lang)

        lines: List[OCRLineResult] = []
        for line in (res.get("lines", []) if isinstance(res, dict) else []):
            ltxt = str(line.get("text", "")).strip()
            words = line.get("words", [])
            if not ltxt:
                continue
            xs, ys, x2s, y2s = [], [], [], []
            for w in words:
                br = w.get("bounding_rect", {})
                x = float(br.get("x", 0.0))
                y = float(br.get("y", 0.0))
                bw = float(br.get("width", 0.0))
                bh = float(br.get("height", 0.0))
                xs.append(x)
                ys.append(y)
                x2s.append(x + bw)
                y2s.append(y + bh)
            if xs:
                bx, by = min(xs) / scale, min(ys) / scale
                bw, bh = (max(x2s) - min(xs)) / scale, (max(y2s) - min(ys)) / scale
                bbox = [round(bx, 1), round(by, 1), round(bw, 1), round(bh, 1)]
                poly = [[bbox[0], bbox[1]], [bbox[0] + bbox[2], bbox[1]], [bbox[0] + bbox[2], bbox[1] + bbox[3]], [bbox[0], bbox[1] + bbox[3]]]
            else:
                bbox = [0.0, 0.0, 0.0, 0.0]
                poly = []
            lines.append(
                OCRLineResult(
                    text=unicodedata.normalize("NFC", ltxt),
                    confidence=0.88,  # WinRT does not expose per-token logits; mark standard WinRT heuristic
                    bbox=bbox,
                    polygon=poly,
                    script_detected=self._detect_script(ltxt),
                )
            )
        return lines, ops

    @staticmethod
    def _attach_line_geometry(lines: List[OCRLineResult], img_w: int, img_h: int) -> None:
        w = max(1.0, float(img_w))
        h = max(1.0, float(img_h))
        for idx, ln in enumerate(lines):
            ln.line_id = f"ocr_{idx}"
            if ln.bbox and len(ln.bbox) == 4:
                bx, by, bw, bh = ln.bbox
                ln.norm_bbox = [
                    round(max(0.0, min(1.0, bx / w)), 5),
                    round(max(0.0, min(1.0, by / h)), 5),
                    round(max(0.0, min(1.0, bw / w)), 5),
                    round(max(0.0, min(1.0, bh / h)), 5),
                ]
            if ln.polygon:
                ln.norm_polygon = [
                    [
                        round(max(0.0, min(1.0, pt[0] / w)), 5),
                        round(max(0.0, min(1.0, pt[1] / h)), 5),
                    ]
                    for pt in ln.polygon
                ]

    def recognize_bytes(
        self,
        img_bytes: bytes,
        engine_preference: str = "auto",  # 'auto' | 'rapidocr' | 'winrt' | 'force_fail'
        language_mode: str = "auto",
        preprocess: bool = True,
        try_rotations: bool = True,
    ) -> Dict[str, Any]:
        """Executes physical OCR on image bytes with EXIF uprighting, full provenance and zero synthetic fabrication."""
        t0 = time.perf_counter()
        sha256 = hashlib.sha256(img_bytes).hexdigest()

        try:
            t_dec0 = time.perf_counter()
            opened = Image.open(io.BytesIO(img_bytes))
            exif_tag = opened.getexif().get(274, 1) if hasattr(opened, "getexif") else 1
            pil_img = ImageOps.exif_transpose(opened).convert("RGB")
            orig_w, orig_h = pil_img.size
            bgr_img = cv2.cvtColor(np.array(pil_img), cv2.COLOR_RGB2BGR)
            decode_ms = (time.perf_counter() - t_dec0) * 1000.0
        except Exception as e:
            elapsed = (time.perf_counter() - t0) * 1000
            prov = EngineExecutionProvenance(
                ocr_engine="OCR_UNAVAILABLE",
                ocr_model_version="none",
                inference_status="OCR_FAILED",
                fallback_applied=True,
                fallback_reason=f"IMAGE_DECODE_FAILED: {e}",
                execution_time_ms=round(elapsed, 2),
                orientation_recovered_deg=0,
                preprocessing_applied=[],
                supported_scripts=[],
                winrt_installed_languages=self._winocr_langs or None,
            )
            return {
                "source_image_sha256": sha256,
                "image_dimensions": None,
                "raw_text": "",
                "lines": [],
                "word_count": 0,
                "mean_confidence": 0.0,
                "detected_scripts": [],
                "provenance": asdict(prov),
            }

        if engine_preference == "force_fail":
            elapsed = (time.perf_counter() - t0) * 1000
            prov = EngineExecutionProvenance(
                ocr_engine="OCR_UNAVAILABLE",
                ocr_model_version="none",
                inference_status="OCR_ENGINE_UNAVAILABLE",
                fallback_applied=True,
                fallback_reason="MANUAL_TEST_FORCE_OCR_FAILURE",
                execution_time_ms=round(elapsed, 2),
                orientation_recovered_deg=0,
                preprocessing_applied=[],
                supported_scripts=[],
                winrt_installed_languages=self._winocr_langs or None,
            )
            return {
                "source_image_sha256": sha256,
                "image_dimensions": [orig_w, orig_h],
                "raw_text": "",
                "lines": [],
                "word_count": 0,
                "mean_confidence": 0.0,
                "detected_scripts": [],
                "provenance": asdict(prov),
            }

        use_rapid = engine_preference in ("auto", "rapidocr") and self._rapidocr_available
        use_winrt_only = engine_preference == "winrt"

        if use_rapid and not use_winrt_only:
            try:
                lines, rot_deg, ops, stage_ms = self._run_rapidocr(
                    bgr_img, language_mode=language_mode, preprocess=preprocess, try_rotations=try_rotations
                )
                if exif_tag != 1:
                    ops = [f"EXIF_TRANSPOSE_{exif_tag}"] + list(ops)
                self._attach_line_geometry(lines, orig_w, orig_h)
                elapsed = (time.perf_counter() - t0) * 1000
                stage_ms["decode_ms"] = round(decode_ms, 2)
                raw_text = "\n".join(l.text for l in lines)
                mean_conf = float(np.mean([l.confidence for l in lines])) if lines else 0.0
                scripts = sorted({l.script_detected for l in lines})
                supported = ["Latin"] + (["Devanagari"] if self._hi_ocr is not None else [])
                ver = (
                    f"en_PP-OCRv5+{self._hi_model_tag}/rapidocr-1.4.4"
                    if self._hi_ocr is not None
                    else "PP-OCRv4/rapidocr-1.4.4"
                )

                prov = EngineExecutionProvenance(
                    ocr_engine="RAPIDOCR_ONNX_CPU",
                    ocr_model_version=ver,
                    inference_status="SUCCESS" if lines else "NO_TEXT_DETECTED",
                    fallback_applied=False,
                    fallback_reason=None,
                    execution_time_ms=round(elapsed, 2),
                    orientation_recovered_deg=rot_deg,
                    preprocessing_applied=ops,
                    supported_scripts=supported,
                    winrt_installed_languages=self._winocr_langs or None,
                    stage_timings_ms=stage_ms,
                )
                return {
                    "source_image_sha256": sha256,
                    "image_dimensions": [orig_w, orig_h],
                    "raw_text": raw_text,
                    "lines": [asdict(l) for l in lines],
                    "word_count": len(raw_text.split()),
                    "mean_confidence": round(mean_conf, 4),
                    "detected_scripts": scripts,
                    "provenance": asdict(prov),
                }
            except Exception as rapid_err:
                fallback_reason = f"RAPIDOCR_FAILED: {rapid_err}"
        else:
            fallback_reason = self._rapidocr_error or ("WINRT_EXPLICITLY_SELECTED" if use_winrt_only else "RAPIDOCR_UNAVAILABLE")

        # Fallback: Windows Native WinRT OCR
        if self._winocr_available and engine_preference != "rapidocr":
            try:
                lines, ops = self._run_winrt(bgr_img, preprocess=preprocess)
                if exif_tag != 1:
                    ops = [f"EXIF_TRANSPOSE_{exif_tag}"] + list(ops)
                self._attach_line_geometry(lines, orig_w, orig_h)
                elapsed = (time.perf_counter() - t0) * 1000
                raw_text = "\n".join(l.text for l in lines)
                mean_conf = float(np.mean([l.confidence for l in lines])) if lines else 0.0
                scripts = sorted({l.script_detected for l in lines})
                prov = EngineExecutionProvenance(
                    ocr_engine="WINRT_WINOCR",
                    ocr_model_version="winocr-0.0.15/winrt",
                    inference_status="FALLBACK_WINRT" if not use_winrt_only else ("SUCCESS" if lines else "NO_TEXT_DETECTED"),
                    fallback_applied=not use_winrt_only,
                    fallback_reason=None if use_winrt_only else fallback_reason,
                    execution_time_ms=round(elapsed, 2),
                    orientation_recovered_deg=0,
                    preprocessing_applied=ops,
                    supported_scripts=["Latin"] + (["Devanagari"] if any("hi" in l.lower() for l in self._winocr_langs) else []),
                    winrt_installed_languages=self._winocr_langs,
                )
                return {
                    "source_image_sha256": sha256,
                    "image_dimensions": [orig_w, orig_h],
                    "raw_text": raw_text,
                    "lines": [asdict(l) for l in lines],
                    "word_count": len(raw_text.split()),
                    "mean_confidence": round(mean_conf, 4),
                    "detected_scripts": scripts,
                    "provenance": asdict(prov),
                }
            except Exception as win_err:
                fallback_reason = f"{fallback_reason} | WINRT_FAILED: {win_err}"

        # Explicit Deterministic Failure (Zero fabricated text)
        elapsed = (time.perf_counter() - t0) * 1000
        prov = EngineExecutionProvenance(
            ocr_engine="OCR_UNAVAILABLE",
            ocr_model_version="none",
            inference_status="OCR_ENGINE_UNAVAILABLE",
            fallback_applied=True,
            fallback_reason=fallback_reason,
            execution_time_ms=round(elapsed, 2),
            orientation_recovered_deg=0,
            preprocessing_applied=[],
            supported_scripts=[],
            winrt_installed_languages=self._winocr_langs or None,
        )
        return {
            "source_image_sha256": sha256,
            "image_dimensions": [orig_w, orig_h],
            "raw_text": "",
            "lines": [],
            "word_count": 0,
            "mean_confidence": 0.0,
            "detected_scripts": [],
            "provenance": asdict(prov),
        }
