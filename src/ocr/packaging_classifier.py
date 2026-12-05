"""
Packaging Image Identification & Classification Module (Milestone 4.3 — Workstream A).

Separates genuine packaging/label images (back-of-pack, MRP sticker, statutory panel,
nutrition/ingredients panel) from ordinary studio product photographs so statutory OCR
is targeted rather than run indiscriminately on every product photo.

Classification statuses:
- PACKAGING_IMAGE_FOUND
- NO_PACKAGING_IMAGE
- PACKAGING_IMAGE_UNCERTAIN
- IMAGE_DOWNLOAD_FAILED
"""

from dataclasses import asdict, dataclass
import datetime
import hashlib
import io
import os
import re
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import cv2
import numpy as np
from PIL import Image, ImageOps


PACKAGING_URL_HINTS = re.compile(
    r"(?:packaging|back|label|mrp|ingredients|nutrition|statutory|spec|barcode|box_side|info_panel)",
    re.IGNORECASE,
)


MAX_COMPRESSED_BYTES = 10 * 1024 * 1024  # 10 MB hard limit
MAX_IMAGE_PIXELS_GUARD = 40_000_000  # 40 MP decompression-bomb cap
MAX_IMAGE_SIDE_PX = 10_000
ALLOWED_PIL_FORMATS = {"JPEG", "PNG", "WEBP", "BMP", "TIFF", "MPO", "GIF"}
Image.MAX_IMAGE_PIXELS = MAX_IMAGE_PIXELS_GUARD


@dataclass
class ImageProvenanceMetadata:
    image_source: str  # e.g. 'MARKETPLACE_GALLERY', 'LISTING_MAIN_IMAGE', 'USER_SUPPLIED_PACKAGING', 'LOCAL_DATASET'
    image_url: Optional[str]
    dimensions: Optional[List[int]]  # [width, height]
    sha256: Optional[str]
    acquisition_timestamp: str
    download_status: str  # 'AVAILABLE' | 'IMAGE_DOWNLOAD_FAILED'
    failure_reason: Optional[str] = None


MAX_COMPRESSED_BYTES = 10 * 1024 * 1024  # 10 MB hard limit
MAX_IMAGE_PIXELS_GUARD = 40_000_000  # 40 MP decompression-bomb cap
MAX_IMAGE_SIDE_PX = 10_000
ALLOWED_PIL_FORMATS = {"JPEG", "PNG", "WEBP", "BMP", "TIFF", "MPO", "GIF"}
Image.MAX_IMAGE_PIXELS = MAX_IMAGE_PIXELS_GUARD


@dataclass
class PackagingClassificationResult:
    classification_status: str  # PACKAGING_IMAGE_FOUND | NO_PACKAGING_IMAGE | PACKAGING_IMAGE_UNCERTAIN | IMAGE_DOWNLOAD_FAILED
    is_packaging_candidate: bool
    should_run_statutory_ocr: bool
    packaging_score: float
    text_box_count: int
    text_area_ratio: float
    vertical_span_ratio: float
    laplacian_blur_score: float
    classification_method: str
    provenance: ImageProvenanceMetadata
    notes: str

    def to_dict(self) -> Dict[str, Any]:
        d = asdict(self)
        return d


class PackagingImageClassifier:
    """
    Lightweight structural + text-region + dial/screen discrimination classifier distinguishing
    packaging/label imagery from watch dials, screens/displays, and ordinary product photography.
    """

    PACKAGING_CUE_RE = re.compile(
        r"(?:\bm\.?\s*r\.?\s*p\b|\bnet\s*(?:wt|weight|qty|quantity|vol)\b|\bbatch\b|\blot\s*no\b|\bb\.?\s*no\b|"
        r"\bmfd\b|\bmfg\b|\bpkd\b|\bfssai\b|\blic\.?\s*no\b|\bingredients?\b|\bnutrition(?:al)?\b|"
        r"\benergy\b|\bkcal\b|\bprotein\b|\bcarbohydrat|\bsugar|\bfat\b|\bsodium\b|"
        r"\bmanufactur|\bpacked\s*by\b|\bmarketed\s*by\b|\bimported\s*by\b|\ballergen|\bstorage\b|"
        r"\bbest\s*before\b|\buse\s*by\b|\bexpir|\binclusive\s*of\s*all\s*tax|\bincl\.?\s*of\b|"
        r"\bproprietary\s*food\b|\bmalt\s*based\b|\bmasala\b|\bbiscuit|\boil\b|\bpaneer\b|"
        r"\bpvt\.?\s*ltd\b|\blimited\b|\bcustomer\s*care\b|\btoll\s*free\b|\bconsume\s*within\b|"
        r"₹|\brs\.?\s*\d|\d+\s*/-|\d+\s*(?:ml|gm|g|kg|ltr|mcg|mg)\b|[\u0900-\u097F]{2,})",
        re.IGNORECASE,
    )
    WATCH_DIAL_CUE_RE = re.compile(
        r"(?:\bquartz\b|\bchronograph\b|\btachymetre\b|\bswiss\s*made\b|\bautomatic\b|\bwater\s*resist|\bformula\s*1\b|"
        r"\bbritex\b|\btitan\b|\bsonata\b|\bfastrack\b|\btag\s*heuer\b|\bheuer\b|\bcasio\b|\btimex\b|\btimes\b|\brolex\b|\bfossil\b)",
        re.IGNORECASE,
    )
    WATCH_NUMERAL_RE = re.compile(
        r"^(?:I|II|III|IV|V|VI|VII|VIII|IX|X|XI|XII|1|2|3|4|5|6|7|8|9|10|11|12|15|20|25|30|35|40|45|50|55|60|65|70|75|80|90|100|120|145|150|180|200|240|1051|1551|1501)$",
        re.IGNORECASE,
    )
    SCREEN_UI_RE = re.compile(
        r"(?:\b(?:mon|tue|wed|thu|fri|sat|sun)\b|\b(?:am|pm|bpm|steps|noise|amazfit|fitbit)\b)",
        re.IGNORECASE,
    )

    def __init__(self, text_detector: Any = None, rapid_ocr_instance: Any = None):
        self._rapid_ocr = rapid_ocr_instance
        self._text_detector = text_detector if text_detector is not None else getattr(rapid_ocr_instance, "text_det", None)
        self._detector_method = "RAPIDOCR_PP_OCRV4_DET" if self._text_detector is not None else "UNINITIALIZED"
        if self._text_detector is None:
            self._init_detector()

    def _init_detector(self):
        try:
            from rapidocr_onnxruntime.main import RapidOCR

            # Resolve bundled PP-OCRv4 detection model ONLY (do not load duplicate cls/rec heads)
            probe = RapidOCR(use_det=True, use_cls=False, use_rec=False)
            self._text_detector = probe.text_det
            self._detector_method = "RAPIDOCR_PP_OCRV4_DET"
        except Exception:
            self._text_detector = None
            self._detector_method = "OPENCV_GRADIENT_TEXT_DENSITY"

    @staticmethod
    def compute_sha256(img_bytes: bytes) -> str:
        return hashlib.sha256(img_bytes).hexdigest()

    @staticmethod
    def compute_laplacian_blur(bgr_img: np.ndarray) -> float:
        gray = cv2.cvtColor(bgr_img, cv2.COLOR_BGR2GRAY)
        return float(round(cv2.Laplacian(gray, cv2.CV_64F).var(), 2))

    def _detect_text_regions_cv(self, bgr_img: np.ndarray) -> Tuple[int, float, float]:
        """Fallback morphological horizontal stroke density estimator if ONNX det unavailable."""
        gray = cv2.cvtColor(bgr_img, cv2.COLOR_BGR2GRAY)
        h, w = gray.shape
        total_area = max(1, h * w)
        grad_x = cv2.Sobel(gray, cv2.CV_32F, 1, 0, ksize=3)
        grad_x = np.absolute(grad_x)
        max_val = grad_x.max() if grad_x.size else 0
        if max_val > 0:
            grad_x = (grad_x / max_val * 255).astype(np.uint8)
        else:
            grad_x = grad_x.astype(np.uint8)
        _, thresh = cv2.threshold(grad_x, 45, 255, cv2.THRESH_BINARY)
        kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (15, 3))
        closed = cv2.morphologyEx(thresh, cv2.MORPH_CLOSE, kernel)
        contours, _ = cv2.findContours(closed, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        boxes = []
        for c in contours:
            x, y, bw, bh = cv2.boundingRect(c)
            if bw >= 20 and bh >= 8 and bw < w * 0.92 and bh < h * 0.35 and (bw / max(1, bh)) >= 1.4:
                boxes.append((x, y, bw, bh))
        box_area = sum(bw * bh for (_, _, bw, bh) in boxes)
        y_coords = [y for (_, y, _, _) in boxes] + [y + bh for (_, y, _, bh) in boxes]
        v_span = (max(y_coords) - min(y_coords)) / h if y_coords else 0.0
        return len(boxes), min(1.0, box_area / total_area), float(v_span)

    def _detect_text_regions(self, bgr_img: np.ndarray) -> Tuple[int, float, float, str, Optional[np.ndarray], Optional[Any]]:
        h, w = bgr_img.shape[:2]
        # Bound classification probe resolution to <=960px max side so 12-16MP photos classify
        # in <1s instead of 15s+ without distorting normalized text area/vertical-span ratios.
        det_img = bgr_img
        if max(h, w) > 960:
            scale = 960.0 / float(max(h, w))
            det_img = cv2.resize(bgr_img, (max(1, int(w * scale)), max(1, int(h * scale))), interpolation=cv2.INTER_AREA)
        dh, dw = det_img.shape[:2]
        total_area = max(1, dh * dw)

        if self._text_detector is not None:
            try:
                dt_boxes, _ = self._text_detector(det_img)
                if dt_boxes is None or len(dt_boxes) == 0:
                    return 0, 0.0, 0.0, self._detector_method, det_img, None
                box_area = 0.0
                ys = []
                for box in dt_boxes:
                    xs = [pt[0] for pt in box]
                    y_pts = [pt[1] for pt in box]
                    bw = max(0.0, max(xs) - min(xs))
                    bh = max(0.0, max(y_pts) - min(y_pts))
                    box_area += bw * bh
                    ys.extend(y_pts)
                v_span = (max(ys) - min(ys)) / dh if ys else 0.0
                return len(dt_boxes), min(1.0, box_area / total_area), float(v_span), self._detector_method, det_img, dt_boxes
            except Exception:
                pass

        cnt, ratio, span = self._detect_text_regions_cv(det_img)
        return cnt, ratio, span, "OPENCV_GRADIENT_TEXT_DENSITY", det_img, None

    def _screen_non_packaging_tokens(
        self,
        det_img: Optional[np.ndarray],
        dt_boxes: Optional[Any],
    ) -> Optional[Tuple[str, str]]:
        """
        Lightweight token-level gate on sparse / dial-like candidate regions (2..45 boxes)
        to distinguish watch dials, smartwatch displays, and clean studio hardware from real packaging.
        Returns (scene_label, reason) when the image is clearly NOT packaging, else None.
        """
        if self._rapid_ocr is None or det_img is None or dt_boxes is None or len(dt_boxes) < 2:
            return None
        if len(dt_boxes) > 45:
            return None
        try:
            crops = self._rapid_ocr.get_crop_img_list(det_img, dt_boxes[:30])
            rec_res, _ = self._rapid_ocr.text_rec(crops, False)
        except Exception:
            return None

        tokens = [str(r[0]).strip() for r in (rec_res or []) if r and str(r[0]).strip() and float(r[1]) >= 0.40]
        if not tokens:
            return ("STUDIO_HARDWARE_NO_TEXT", "Detected regions contained no readable text (texture/mesh artifact).")

        joined = " ".join(tokens)
        if self.PACKAGING_CUE_RE.search(joined):
            return None

        alpha_words_ge3 = [w for w in re.findall(r"[A-Za-z\u0900-\u097F]{3,}", joined)]
        watch_cues = len(self.WATCH_DIAL_CUE_RE.findall(joined))
        dial_num_hits = sum(1 for t in tokens if self.WATCH_NUMERAL_RE.match(t))
        screen_hits = len(self.SCREEN_UI_RE.findall(joined))
        short_digit_hits = sum(1 for t in tokens if re.fullmatch(r"\d{1,4}", t))

        if watch_cues >= 1 and (dial_num_hits >= 1 or len(alpha_words_ge3) <= 4):
            return ("WATCH_DIAL", f"Watch dial markings/numerals detected ({tokens[:6]}) without packaging cues.")
        if dial_num_hits >= 4 and len(alpha_words_ge3) <= 3:
            return ("WATCH_DIAL", f"Circular bezel/clock numeral pattern detected ({tokens[:6]}) without packaging cues.")
        if screen_hits >= 1 and (short_digit_hits >= 1 or len(tokens) <= 8):
            return ("SCREEN_DISPLAY", f"Smartwatch/device display clock/UI tokens detected ({tokens[:6]}) without packaging cues.")
        if len(alpha_words_ge3) <= 1 and len(tokens) <= 6:
            return ("ORDINARY_PRODUCT_PHOTO", f"Minimal non-packaging branding/texture tokens ({tokens[:4]}) without statutory/label text.")
        return None

    def classify_bytes(
        self,
        img_bytes: Optional[bytes],
        image_source: str = "UNKNOWN",
        image_url: Optional[str] = None,
        acquisition_timestamp: Optional[str] = None,
        download_failed: bool = False,
        failure_reason: Optional[str] = None,
        explicit_packaging_evidence: bool = False,
    ) -> PackagingClassificationResult:
        """Classifies raw image bytes into packaging vs ordinary product photo."""
        ts = acquisition_timestamp or datetime.datetime.now(datetime.timezone.utc).isoformat()

        if download_failed or not img_bytes or len(img_bytes) < 32:
            prov = ImageProvenanceMetadata(
                image_source=image_source,
                image_url=image_url,
                dimensions=None,
                sha256=None,
                acquisition_timestamp=ts,
                download_status="IMAGE_DOWNLOAD_FAILED",
                failure_reason=failure_reason or "EMPTY_OR_UNFETCHED_IMAGE_BYTES",
            )
            return PackagingClassificationResult(
                classification_status="IMAGE_DOWNLOAD_FAILED",
                is_packaging_candidate=False,
                should_run_statutory_ocr=False,
                packaging_score=0.0,
                text_box_count=0,
                text_area_ratio=0.0,
                vertical_span_ratio=0.0,
                laplacian_blur_score=0.0,
                classification_method=self._detector_method,
                provenance=prov,
                notes=failure_reason or "Image could not be downloaded or decoded.",
            )

        sha = self.compute_sha256(img_bytes)
        if len(img_bytes) > MAX_COMPRESSED_BYTES:
            prov = ImageProvenanceMetadata(
                image_source=image_source,
                image_url=image_url,
                dimensions=None,
                sha256=sha,
                acquisition_timestamp=ts,
                download_status="IMAGE_DOWNLOAD_FAILED",
                failure_reason=f"COMPRESSED_PAYLOAD_TOO_LARGE:{len(img_bytes)}",
            )
            return PackagingClassificationResult(
                classification_status="IMAGE_DOWNLOAD_FAILED",
                is_packaging_candidate=False,
                should_run_statutory_ocr=False,
                packaging_score=0.0,
                text_box_count=0,
                text_area_ratio=0.0,
                vertical_span_ratio=0.0,
                laplacian_blur_score=0.0,
                classification_method=self._detector_method,
                provenance=prov,
                notes=f"Image payload exceeds {MAX_COMPRESSED_BYTES} byte cap.",
            )

        try:
            with Image.open(io.BytesIO(img_bytes)) as opened:
                fmt = (opened.format or "").upper()
                if fmt not in ALLOWED_PIL_FORMATS:
                    raise ValueError(f"UNSUPPORTED_IMAGE_FORMAT:{fmt or 'UNKNOWN'}")
                opened = ImageOps.exif_transpose(opened)
                w, h = opened.size
                if w <= 0 or h <= 0 or w * h > MAX_IMAGE_PIXELS_GUARD or max(w, h) > MAX_IMAGE_SIDE_PX:
                    raise Image.DecompressionBombError(f"DECOMPRESSION_BOMB_OR_OVERSIZED:{w}x{h}")
                pil_img = opened.convert("RGB")
            bgr = cv2.cvtColor(np.array(pil_img), cv2.COLOR_RGB2BGR)
        except Exception as e:
            prov = ImageProvenanceMetadata(
                image_source=image_source,
                image_url=image_url,
                dimensions=None,
                sha256=sha,
                acquisition_timestamp=ts,
                download_status="IMAGE_DOWNLOAD_FAILED",
                failure_reason=f"IMAGE_DECODE_ERROR: {e}",
            )
            return PackagingClassificationResult(
                classification_status="IMAGE_DOWNLOAD_FAILED",
                is_packaging_candidate=False,
                should_run_statutory_ocr=False,
                packaging_score=0.0,
                text_box_count=0,
                text_area_ratio=0.0,
                vertical_span_ratio=0.0,
                laplacian_blur_score=0.0,
                classification_method=self._detector_method,
                provenance=prov,
                notes=f"Invalid/corrupted image payload: {e}",
            )

        prov = ImageProvenanceMetadata(
            image_source=image_source,
            image_url=image_url,
            dimensions=[w, h],
            sha256=sha,
            acquisition_timestamp=ts,
            download_status="AVAILABLE",
        )

        blur_score = self.compute_laplacian_blur(bgr)
        box_count, area_ratio, v_span, method, det_img, dt_boxes = self._detect_text_regions(bgr)
        url_hint = bool(image_url and PACKAGING_URL_HINTS.search(image_url))

        non_pkg_screen = None
        if not explicit_packaging_evidence and not url_hint and box_count >= 2:
            non_pkg_screen = self._screen_non_packaging_tokens(det_img, dt_boxes)

        # Weighted heuristic packaging-density score [0, 1]
        # Clean product shots (e.g. sneakers, headphones, watches) typically have 0-2 small logo boxes (<1% area).
        # Packaging / back-of-pack panels exhibit dense multi-line regions (>= 5 boxes or >2.5% area across vertical span).
        score = 0.0
        score += min(0.45, (box_count / 12.0) * 0.45)
        score += min(0.35, (area_ratio / 0.08) * 0.35)
        score += min(0.20, (v_span / 0.55) * 0.20)
        if url_hint:
            score = min(1.0, score + 0.15)
        if explicit_packaging_evidence:
            score = max(score, 0.85)
        if non_pkg_screen is not None:
            score = min(score, 0.32)
        score = round(score, 4)

        if explicit_packaging_evidence:
            status = "PACKAGING_IMAGE_FOUND"
            is_pkg = True
            run_ocr = True
            note = f"User-supplied supplementary packaging evidence verified ({w}x{h}, {box_count} detected text regions)."
        elif non_pkg_screen is not None:
            status = "NO_PACKAGING_IMAGE"
            is_pkg = False
            run_ocr = False
            scene_tag, scene_reason = non_pkg_screen
            note = f"[{scene_tag}] {scene_reason} Statutory packaging OCR intentionally skipped."
        elif box_count >= 5 or (box_count >= 3 and area_ratio >= 0.025) or (url_hint and box_count >= 2):
            status = "PACKAGING_IMAGE_FOUND"
            is_pkg = True
            run_ocr = True
            note = f"Dense multi-region text layout detected ({box_count} text boxes, {area_ratio*100:.1f}% coverage) consistent with product packaging/label."
        elif box_count >= 2:
            status = "PACKAGING_IMAGE_UNCERTAIN"
            is_pkg = False
            run_ocr = True  # Targeted verification permitted for uncertain label candidates, flagged explicitly
            note = f"Moderate text presence ({box_count} text boxes, {area_ratio*100:.1f}% coverage); packaging status uncertain (could be branded front view or sparse label)."
        else:
            status = "NO_PACKAGING_IMAGE"
            is_pkg = False
            run_ocr = False  # Do NOT run packaging OCR indiscriminately on ordinary clean product photographs
            note = f"Ordinary clean product photograph ({box_count} text boxes, {area_ratio*100:.2f}% coverage). Statutory packaging OCR intentionally skipped."

        return PackagingClassificationResult(
            classification_status=status,
            is_packaging_candidate=is_pkg,
            should_run_statutory_ocr=run_ocr,
            packaging_score=float(score),
            text_box_count=int(box_count),
            text_area_ratio=round(float(area_ratio), 5),
            vertical_span_ratio=round(float(v_span), 4),
            laplacian_blur_score=float(blur_score),
            classification_method=method,
            provenance=prov,
            notes=note,
        )

    def classify_file(
        self,
        file_path: Path,
        image_source: str = "LOCAL_FILE",
        image_url: Optional[str] = None,
        explicit_packaging_evidence: bool = False,
    ) -> PackagingClassificationResult:
        p = Path(file_path)
        if not p.exists():
            return self.classify_bytes(
                None,
                image_source=image_source,
                image_url=image_url,
                download_failed=True,
                failure_reason=f"FILE_NOT_FOUND: {p}",
            )
        return self.classify_bytes(
            p.read_bytes(),
            image_source=image_source,
            image_url=image_url,
            explicit_packaging_evidence=explicit_packaging_evidence,
        )
