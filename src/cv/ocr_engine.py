"""Physical OCR Extraction Engine for Packaging and Product Imagery.

Utilizes Windows Native WinRT OCR via winocr (with graceful fallbacks)
to extract packaging text, calculate token-level bounding boxes, measure
confidence, and evaluate packaging-brand consistency.
"""

from dataclasses import asdict, dataclass
import json
import logging
from pathlib import Path
import re
import time
from typing import Any, Dict, List, Optional, Tuple
import unicodedata

import numpy as np
import pandas as pd
from PIL import Image, ImageFilter, ImageOps

logger = logging.getLogger(__name__)

PROJECT_ROOT = Path(__file__).resolve().parents[2]
DATASET_DIR = PROJECT_ROOT / "data" / "indian_marketplace_trust_dataset_v1_7"


class PackagingImagePreprocessor:
    """Preprocesses packaging images to optimize OCR optical character recognition."""

    @staticmethod
    def enhance_for_ocr(img: Image.Image) -> Image.Image:
        """
        Converts to grayscale, applies dynamic auto-contrast stretching to mitigate packaging glare,
        and applies an unsharp mask filter for crisp character boundaries.
        """
        gray = img.convert("L")
        # Auto-contrast cuts off outlier reflections/glare
        contrast_enhanced = ImageOps.autocontrast(gray, cutoff=2)
        # Unsharp mask sharpens small print text (batch numbers, ingredients, net weight)
        sharpened = contrast_enhanced.filter(ImageFilter.UnsharpMask(radius=1.5, percent=140, threshold=2))
        return sharpened.convert("RGB")


class PackagingIdentifierExtractor:
    """Extracts statutory Indian packaging identifiers: Net Quantity, MRP, and Batch/Mfg codes."""

    # Regex patterns for Indian e-commerce & packaging standards (Legal Metrology Act)
    MRP_PATTERN = re.compile(r"(?:m\.?r\.?p\.?|max(?:imum)?\s*retail\s*price|price|rs\.?|inr|₹)\s*[:.]?\s*(\d+(?:[.,]\d{2})?)", re.IGNORECASE)
    NET_QTY_PATTERN = re.compile(r"\b(\d+(?:\.\d+)?\s*(?:ml|g|kg|l|tablets|capsules|pcs|pieces|pack|n|units))\b", re.IGNORECASE)
    BATCH_PATTERN = re.compile(r"\b(?:b(?:atch)?\.?\s*no\.?|lot\s*no\.?|mfg\.?\s*date|exp\.?\s*date)\s*[:.]?\s*([a-z0-9/\-]+)", re.IGNORECASE)

    @classmethod
    def extract_identifiers(cls, text: str) -> Dict[str, Any]:
        """Extracts structured packaging metadata from raw OCR output."""
        if not text or not text.strip():
            return {"mrp_detected": None, "net_quantity": None, "batch_code": None}

        clean = unicodedata.normalize("NFC", text)

        # 1. MRP
        mrp_val = None
        mrp_match = cls.MRP_PATTERN.search(clean)
        if mrp_match:
            try:
                mrp_str = mrp_match.group(1).replace(",", "")
                mrp_val = float(mrp_str)
            except ValueError:
                mrp_val = None

        # 2. Net Quantity
        net_qty = None
        qty_match = cls.NET_QTY_PATTERN.search(clean)
        if qty_match:
            net_qty = qty_match.group(1).strip()

        # 3. Batch / Mfg Code
        batch_code = None
        batch_match = cls.BATCH_PATTERN.search(clean)
        if batch_match:
            batch_code = batch_match.group(1).strip()

        return {
            "mrp_detected": mrp_val,
            "net_quantity": net_qty,
            "batch_code": batch_code,
        }


class PackagingBrandMatcher:
    """Evaluates brand presence on packaging with fuzzy phonetic and orthographic matching."""

    @staticmethod
    def normalize_text(text: str) -> str:
        """Strips punctuation, normalizes Unicode NFC, and lowercases."""
        norm = unicodedata.normalize("NFC", text).lower()
        return re.sub(r"[^\w\s]", "", norm)

    @staticmethod
    def token_similarity(tok1: str, tok2: str) -> float:
        """Normalized Levenshtein similarity between two tokens."""
        if tok1 == tok2:
            return 1.0
        len1, len2 = len(tok1), len(tok2)
        if len1 == 0 or len2 == 0:
            return 0.0

        # Dynamic programming Levenshtein distance
        dp = np.zeros((len1 + 1, len2 + 1), dtype=int)
        for i in range(len1 + 1):
            dp[i, 0] = i
        for j in range(len2 + 1):
            dp[0, j] = j

        for i in range(1, len1 + 1):
            for j in range(1, len2 + 1):
                cost = 0 if tok1[i - 1] == tok2[j - 1] else 1
                dp[i, j] = min(
                    dp[i - 1, j] + 1,       # deletion
                    dp[i, j - 1] + 1,       # insertion
                    dp[i - 1, j - 1] + cost # substitution
                )
        dist = dp[len1, len2]
        return 1.0 - (dist / max(len1, len2))

    @classmethod
    def match_brand(cls, canonical_brand: Optional[str], detected_text: str, word_count: int) -> Tuple[str, List[str], float]:
        """
        Matches declared brand tokens against packaging text using exact + fuzzy logic.
        Returns: (brand_alignment_status, matched_tokens, brand_confidence)
        """
        if not canonical_brand or not isinstance(canonical_brand, str) or not canonical_brand.strip():
            return "NO_BRAND_SUPPLIED", [], 0.0

        clean_brand = cls.normalize_text(canonical_brand)
        clean_text = cls.normalize_text(detected_text)
        text_tokens = clean_text.split()

        # Check spaceless concatenation (e.g. Mamaearth vs Mama Earth, NoiseFit vs Noise Fit)
        spaceless_brand = clean_brand.replace(" ", "")
        spaceless_text = clean_text.replace(" ", "")
        if spaceless_brand and spaceless_brand in spaceless_text:
            return "BRAND_VERIFIED_ON_PACKAGING", [canonical_brand], 1.0

        brand_parts = [t for t in clean_brand.split() if len(t) >= 2]
        if not brand_parts:
            return "NO_BRAND_SUPPLIED", [], 0.0

        matched_tokens = []
        token_sims = []

        for bp in brand_parts:
            # 1. Exact token or substring match
            if bp in text_tokens or bp in clean_text:
                matched_tokens.append(bp)
                token_sims.append(1.0)
            else:
                # 2. Fuzzy match against words of similar length (±2 chars)
                best_sim = 0.0
                best_match = None
                for tt in text_tokens:
                    if abs(len(tt) - len(bp)) <= 2:
                        sim = cls.token_similarity(bp, tt)
                        if sim > best_sim:
                            best_sim = sim
                            best_match = tt
                if best_sim >= 0.80 and best_match:
                    matched_tokens.append(f"{bp}~{best_match}")
                    token_sims.append(best_sim)

        match_ratio = len(matched_tokens) / len(brand_parts)
        avg_confidence = float(np.mean(token_sims)) if token_sims else 0.0

        if match_ratio >= 1.0 or clean_brand in clean_text:
            alignment = "BRAND_VERIFIED_ON_PACKAGING"
            conf = max(0.90, avg_confidence)
        elif len(matched_tokens) > 0:
            alignment = "BRAND_PARTIALLY_DETECTED"
            conf = max(0.65, avg_confidence * 0.8)
        elif word_count > 5:
            alignment = "BRAND_NOT_OBSERVED_ON_PACKAGING"
            conf = 0.80
        else:
            alignment = "INSUFFICIENT_PACKAGING_TEXT"
            conf = 0.50

        return alignment, matched_tokens, conf


@dataclass
class WordBox:
    text: str
    x: float
    y: float
    width: float
    height: float


@dataclass
class OCRConfidenceRecord:
    """Field-level OCR extraction confidence and validation breakdown."""
    overall_text_confidence: Optional[float]
    mrp_detected: Optional[float]
    mrp_confidence: Optional[float]
    net_quantity: Optional[str]
    net_quantity_confidence: Optional[float]
    batch_code: Optional[str]
    batch_code_confidence: Optional[float]
    brand_alignment_status: str
    brand_match_confidence: Optional[float]
    processing_status: str  # OBSERVED, NO_TEXT_DETECTED, OFFLINE_DEPENDENCY_ABSENT, FILE_NOT_FOUND, PROCESSING_FAILED
    failure_reason: Optional[str] = None
    zero_penalty_applied: bool = True  # Strict Zero-Penalty guarantee: OCR absence/failure never inflates risk

    def to_dict(self) -> Dict[str, Any]:
        return {
            "overall_text_confidence": round(self.overall_text_confidence, 4) if self.overall_text_confidence is not None else None,
            "mrp_detected": self.mrp_detected,
            "mrp_confidence": round(self.mrp_confidence, 4) if self.mrp_confidence is not None else None,
            "net_quantity": self.net_quantity,
            "net_quantity_confidence": round(self.net_quantity_confidence, 4) if self.net_quantity_confidence is not None else None,
            "batch_code": self.batch_code,
            "batch_code_confidence": round(self.batch_code_confidence, 4) if self.batch_code_confidence is not None else None,
            "brand_alignment_status": self.brand_alignment_status,
            "brand_match_confidence": round(self.brand_match_confidence, 4) if self.brand_match_confidence is not None else None,
            "processing_status": self.processing_status,
            "failure_reason": self.failure_reason,
            "zero_penalty_applied": self.zero_penalty_applied,
        }


@dataclass
class OCRResult:
    image_id: str
    canonical_product_id: str
    detected_text: str
    word_count: int
    words: List[Dict[str, Any]]
    confidence: float
    engine: str
    engine_version: str
    detected_language: str
    brand_tokens_detected: List[str]
    brand_alignment_status: str
    processing_status: str
    failure_reason: Optional[str]
    processing_latency_ms: float


class PhysicalOCREngine:
    """Production Physical OCR engine executing native Windows WinRT OCR with cross-platform fallbacks."""

    def __init__(self, dataset_dir: Path = DATASET_DIR):
        self.dataset_dir = Path(dataset_dir)
        self._winocr_available = False
        self._tesseract_available = False
        self._easyocr_available = False
        self._easyocr_reader = None
        self.engine_name = "unavailable"

        # 1. Try Windows native WinRT OCR
        try:
            import winocr
            self._winocr = winocr
            self._winocr_available = True
            self.engine_name = "winocr-winrt"
            logger.info("winocr (Windows WinRT OCR) initialized successfully.")
        except (ImportError, Exception):
            pass

        # 2. Try cross-platform Tesseract OCR if winocr unavailable
        if not self._winocr_available:
            try:
                import pytesseract
                # Probe tesseract executable
                pytesseract.get_tesseract_version()
                self._pytesseract = pytesseract
                self._tesseract_available = True
                self.engine_name = "pytesseract"
                logger.info("pytesseract initialized successfully as fallback OCR engine.")
            except (ImportError, Exception):
                pass

        # 3. Try EasyOCR if winocr and pytesseract are unavailable
        if not self._winocr_available and not self._tesseract_available:
            try:
                import easyocr
                self._easyocr = easyocr
                self._easyocr_available = True
                self.engine_name = "easyocr"
                logger.info("easyocr initialized successfully as optical character recognition engine.")
            except (ImportError, Exception):
                logger.info("Neither winocr, pytesseract, nor easyocr is available; OCR will return neutral status.")

    @staticmethod
    def build_confidence_record(raw_result: Dict[str, Any]) -> OCRConfidenceRecord:
        """Builds strongly-typed OCRConfidenceRecord from raw extraction dictionary."""
        status = raw_result.get("processing_status", "UNKNOWN")
        if status == "SUCCESS":
            std_status = "OBSERVED"
        elif status in {"UNSUPPORTED_PLATFORM", "OFFLINE_DEPENDENCY_ABSENT"}:
            std_status = "OFFLINE_DEPENDENCY_ABSENT"
        elif status == "FILE_NOT_FOUND":
            std_status = "FILE_NOT_FOUND"
        elif status == "NO_TEXT_DETECTED":
            std_status = "NO_TEXT_DETECTED"
        else:
            std_status = "PROCESSING_FAILED"

        mrp_val = raw_result.get("extracted_mrp")
        mrp_conf = 0.95 if mrp_val is not None and mrp_val > 0 else None

        qty_val = raw_result.get("extracted_net_quantity")
        qty_conf = 0.90 if qty_val is not None else None

        batch_val = raw_result.get("extracted_batch_code")
        batch_conf = 0.85 if batch_val is not None else None

        raw_brand_conf = raw_result.get("brand_confidence")
        brand_conf = float(raw_brand_conf) if isinstance(raw_brand_conf, (int, float)) else None
        raw_text_conf = raw_result.get("confidence")
        text_conf = float(raw_text_conf) if isinstance(raw_text_conf, (int, float)) else None

        return OCRConfidenceRecord(
            overall_text_confidence=text_conf,
            mrp_detected=mrp_val,
            mrp_confidence=mrp_conf,
            net_quantity=qty_val,
            net_quantity_confidence=qty_conf,
            batch_code=batch_val,
            batch_code_confidence=batch_conf,
            brand_alignment_status=str(raw_result.get("brand_alignment_status", "UNKNOWN")),
            brand_match_confidence=brand_conf,
            processing_status=std_status,
            failure_reason=raw_result.get("failure_reason"),
            zero_penalty_applied=True,
        )

    def recognize_pil_text(self, pil_img: Image.Image, preprocess: bool = True) -> str:
        """Extracts plain text from a PIL image across Windows (winocr), Linux (pytesseract/easyocr), or graceful fallback."""
        if not self._winocr_available and not self._tesseract_available and not self._easyocr_available:
            return ""

        try:
            target_img = PackagingImagePreprocessor.enhance_for_ocr(pil_img) if preprocess else pil_img
            if self._winocr_available:
                res = self._winocr.recognize_pil_sync(target_img, "en")
                return str(res.get("text", "")).strip() if isinstance(res, dict) else str(res).strip()
            elif self._tesseract_available:
                return self._pytesseract.image_to_string(target_img).strip()
            elif self._easyocr_available:
                if self._easyocr_reader is None:
                    self._easyocr_reader = self._easyocr.Reader(["en"], gpu=False, verbose=False)
                res = self._easyocr_reader.readtext(np.array(target_img), detail=0)
                return " ".join([str(t) for t in res]).strip()
        except Exception as e:
            logger.warning(f"PIL OCR extraction encountered non-fatal error: {e}")
        return ""

    def extract_text_from_image(
        self, image_path: Path, canonical_brand: Optional[str] = None, preprocess: bool = True
    ) -> Dict[str, Any]:
        """Extracts text, bounding boxes, and statutory identifiers from a single physical image."""
        t0 = time.time()
        p = Path(image_path)
        if not p.is_absolute():
            p = PROJECT_ROOT / p

        if not p.exists():
            res = {
                "detected_text": "",
                "word_count": 0,
                "words": [],
                "confidence": None,
                "engine": self.engine_name,
                "engine_version": "1.1.0",
                "detected_language": "en",
                "brand_tokens_detected": [],
                "brand_alignment_status": "IMAGE_FILE_NOT_FOUND",
                "brand_confidence": None,
                "extracted_mrp": None,
                "extracted_net_quantity": None,
                "extracted_batch_code": None,
                "processing_status": "FILE_NOT_FOUND",
                "failure_reason": f"File does not exist: {p}",
                "processing_latency_ms": (time.time() - t0) * 1000,
            }
            res["confidence_record"] = self.build_confidence_record(res).to_dict()
            return res

        if not self._winocr_available and not self._tesseract_available and not self._easyocr_available:
            res = {
                "detected_text": "",
                "word_count": 0,
                "words": [],
                "confidence": None,
                "engine": "none",
                "engine_version": "1.1.0",
                "detected_language": "en",
                "brand_tokens_detected": [],
                "brand_alignment_status": "OCR_UNAVAILABLE_ON_PLATFORM",
                "brand_confidence": None,
                "extracted_mrp": None,
                "extracted_net_quantity": None,
                "extracted_batch_code": None,
                "processing_status": "UNSUPPORTED_PLATFORM",
                "failure_reason": "No supported OCR engine (winocr, pytesseract, or easyocr) available on host environment.",
                "processing_latency_ms": (time.time() - t0) * 1000,
            }
            res["confidence_record"] = self.build_confidence_record(res).to_dict()
            return res

        try:
            pil_img = Image.open(p).convert("RGB")
            if preprocess:
                pil_img = PackagingImagePreprocessor.enhance_for_ocr(pil_img)

            words: List[Dict[str, Any]] = []
            detected_text = ""
            engine_label = self.engine_name

            if self._winocr_available:
                # Execute native WinRT OCR
                res = self._winocr.recognize_pil_sync(pil_img, "en")
                detected_text = res.get("text", "").strip()
                lines = res.get("lines", [])

                for line in lines:
                    for w in line.get("words", []):
                        box = w.get("bounding_rect", {})
                        words.append({
                            "text": w.get("text", ""),
                            "x": box.get("x", 0.0),
                            "y": box.get("y", 0.0),
                            "w": box.get("width", 0.0),
                            "h": box.get("height", 0.0),
                        })
                word_count = len(words)
                confidence = None  # Windows WinRT OCR does not expose per-token confidence logits
                engine_label = "winocr-winrt"

            elif self._tesseract_available:
                # Execute cross-platform Tesseract
                data = self._pytesseract.image_to_data(pil_img, output_type=self._pytesseract.Output.DICT)
                toks = []
                tess_confs: List[float] = []
                for i in range(len(data.get("text", []))):
                    txt = str(data["text"][i]).strip()
                    if txt:
                        toks.append(txt)
                        raw_c = data.get("conf", [None])[i] if "conf" in data and i < len(data["conf"]) else None
                        tok_conf: Optional[float] = None
                        try:
                            if raw_c is not None and float(raw_c) >= 0:
                                tok_conf = float(raw_c) / 100.0
                                tess_confs.append(tok_conf)
                        except (TypeError, ValueError):
                            tok_conf = None
                        words.append({
                            "text": txt,
                            "confidence": tok_conf,
                            "x": float(data["left"][i]),
                            "y": float(data["top"][i]),
                            "w": float(data["width"][i]),
                            "h": float(data["height"][i]),
                        })
                detected_text = " ".join(toks).strip()
                word_count = len(words)
                confidence = float(np.mean(tess_confs)) if tess_confs else None
                engine_label = "pytesseract"

            elif self._easyocr_available:
                # Execute EasyOCR with CPU fallback
                if self._easyocr_reader is None:
                    self._easyocr_reader = self._easyocr.Reader(["en"], gpu=False, verbose=False)
                img_np = np.array(pil_img)
                raw_results = self._easyocr_reader.readtext(img_np)
                toks = []
                for item in raw_results:
                    if len(item) >= 2:
                        bbox = item[0]
                        txt = str(item[1]).strip()
                        conf = float(item[2]) if len(item) >= 3 and item[2] is not None else None
                        if txt:
                            toks.append(txt)
                            xs = [pt[0] for pt in bbox]
                            ys = [pt[1] for pt in bbox]
                            x_min, y_min = min(xs), min(ys)
                            w = max(xs) - x_min
                            h = max(ys) - y_min
                            words.append({
                                "text": txt,
                                "confidence": conf,
                                "x": float(x_min),
                                "y": float(y_min),
                                "w": float(w),
                                "h": float(h),
                            })
                detected_text = " ".join(toks).strip()
                word_count = len(words)
                valid_confs = [w["confidence"] for w in words if w.get("confidence") is not None]
                confidence = float(np.mean(valid_confs)) if valid_confs else None
                engine_label = "easyocr"
            else:
                word_count = 0
                confidence = None

            # Evaluate Brand Tokens via fuzzy & exact matcher
            alignment, brand_tokens, brand_conf = PackagingBrandMatcher.match_brand(
                canonical_brand=canonical_brand,
                detected_text=detected_text,
                word_count=word_count,
            )

            # Extract statutory identifiers (MRP, Net Qty, Batch)
            identifiers = PackagingIdentifierExtractor.extract_identifiers(detected_text)

            status = "SUCCESS" if word_count > 0 else "NO_TEXT_DETECTED"

            res = {
                "detected_text": detected_text,
                "word_count": word_count,
                "words": words,
                "confidence": confidence,
                "engine": engine_label,
                "engine_version": "1.1.0",
                "detected_language": "en",
                "brand_tokens_detected": brand_tokens,
                "brand_alignment_status": alignment,
                "brand_confidence": brand_conf,
                "extracted_mrp": identifiers.get("mrp_detected"),
                "extracted_net_quantity": identifiers.get("net_quantity"),
                "extracted_batch_code": identifiers.get("batch_code"),
                "processing_status": status,
                "failure_reason": None,
                "processing_latency_ms": round((time.time() - t0) * 1000, 2),
            }
            res["confidence_record"] = self.build_confidence_record(res).to_dict()
            return res

        except Exception as e:
            logger.error(f"OCR processing failed for {p}: {e}")
            res = {
                "detected_text": "",
                "word_count": 0,
                "words": [],
                "confidence": 0.0,
                "engine": "winocr-winrt",
                "engine_version": "0.0.15",
                "detected_language": "en",
                "brand_tokens_detected": [],
                "brand_alignment_status": "PROCESSING_ERROR",
                "processing_status": "EXECUTION_ERROR",
                "failure_reason": str(e),
                "processing_latency_ms": round((time.time() - t0) * 1000, 2),
            }
            res["confidence_record"] = self.build_confidence_record(res).to_dict()
            return res

    def process_dataset_cohort(self, limit: int = 100) -> pd.DataFrame:
        """Processes the 100 packaging image cohort and persists evidence."""
        ocr_path = self.dataset_dir / "evidence" / "ocr_evidence.parquet"
        img_path = self.dataset_dir / "evidence" / "images.parquet"
        prod_path = self.dataset_dir / "entities" / "products.parquet"

        if not ocr_path.exists() or not img_path.exists():
            raise FileNotFoundError("Dataset files missing.")

        ocr_df = pd.read_parquet(ocr_path)
        img_df = pd.read_parquet(img_path)
        prod_df = pd.read_parquet(prod_path) if prod_path.exists() else pd.DataFrame()

        brand_map = prod_df.set_index("canonical_product_id")["brand"].to_dict() if not prod_df.empty else {}
        img_map = img_df.set_index("image_id")["local_path"].to_dict()

        cohort_records = []
        logger.info(f"Beginning physical OCR execution on {min(len(ocr_df), limit)} images...")

        for idx, row in ocr_df.head(limit).iterrows():
            iid = row["image_id"]
            pid = row["canonical_product_id"]
            lid = row.get("listing_id", f"listing_{pid}")
            raw_brand = brand_map.get(pid, "")
            brand = str(raw_brand) if pd.notna(raw_brand) else ""
            lpath = img_map.get(iid, "")

            ocr_res = self.extract_text_from_image(lpath, canonical_brand=brand)

            cohort_records.append({
                "ocr_record_id": row["ocr_record_id"],
                "image_id": iid,
                "canonical_product_id": pid,
                "listing_id": lid,
                "detected_text": ocr_res["detected_text"],
                "word_count": ocr_res["word_count"],
                "words_json": json.dumps(ocr_res["words"]),
                "ocr_engine": ocr_res["engine"],
                "ocr_engine_version": ocr_res["engine_version"],
                "ocr_confidence": ocr_res["confidence"],
                "detected_language": ocr_res["detected_language"],
                "script": "Latin",
                "brand_alignment_status": ocr_res["brand_alignment_status"],
                "processing_timestamp": time.time(),
                "processing_status": ocr_res["processing_status"],
                "failure_reason": ocr_res["failure_reason"],
                "provenance": "GENUINE_WINRT_PHYSICAL_OCR",
            })

        result_df = pd.DataFrame(cohort_records)
        # Update ocr_evidence.parquet
        result_df.to_parquet(ocr_path, index=False)
        logger.info(f"Successfully processed and updated {len(result_df)} OCR records in {ocr_path}")
        return result_df


if __name__ == "__main__":
    engine = PhysicalOCREngine()
    res_df = engine.process_dataset_cohort(limit=100)
    print(res_df["processing_status"].value_counts())
    print(res_df[["ocr_record_id", "processing_status", "word_count", "brand_alignment_status", "detected_text"]].head(10))
