"""
Indian Legal Metrology & Statutory Packaging Label Extractor (Milestone 4.3 — Workstream C).

Extracts all 8 Indian statutory packaging field groups where visible & applicable:
1. MRP and currency
2. Batch/lot number
3. Net quantity or net content
4. Manufacturer name and address
5. Packer name and address
6. Importer details where applicable
7. Manufacturing/packing date
8. Relevant licence and registration identifiers (FSSAI, BIS CRS, ISI CM/L, LMPC, AYUSH, CDSCO)

Strict invariants:
- Preserves raw OCR text alongside normalized extracted values.
- Every field carries source image SHA-256, OCR engine/version, confidence, bounding box (if matched),
  validation status, and extraction timestamp.
- Never invents missing values.
- Category-aware applicability: never assumes every product category requires the same fields.
- Never interprets OCR output alone as proof of legal compliance or legal violation.
"""

import datetime
import re
import unicodedata
from dataclasses import asdict, dataclass
from typing import Any, Dict, List, Optional, Tuple


@dataclass
class StatutoryFieldEvidence:
    field_name: str
    applicable_for_category: bool
    raw_extracted_text: Optional[str]
    normalized_value: Optional[str]
    currency: Optional[str]
    source_image_sha256: str
    ocr_engine: str
    ocr_model_version: str
    confidence: float
    bounding_box: Optional[List[float]]  # [x, y, w, h]
    # EXTRACTED_AND_FORMAT_VALIDATED | EXTRACTED_UNVERIFIED_FORMAT | AMBIGUOUS_MULTIPLE_CANDIDATES |
    # INVALID_VALUE | NOT_VISIBLE_ON_IMAGE | UNREADABLE_LOW_CONFIDENCE | NOT_APPLICABLE_FOR_CATEGORY
    validation_status: str
    extraction_timestamp: str
    candidate_values: Optional[List[str]] = None
    calibrated_confidence: Optional[float] = None
    reliability_band: str = "UNVERIFIED"
    validation_notes: Optional[List[str]] = None
    source_image_url: Optional[str] = None
    source_candidate_index: Optional[int] = None
    orientation_recovered_deg: int = 0
    preprocessing_applied: Optional[List[str]] = None

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)


class StatutoryLabelExtractor:
    """
    Multilingual (English + Hindi/Devanagari) extractor for Indian Legal Metrology
    (Packaged Commodities Rules, 2011) & sector-specific packaging declarations.
    """

    # Category-specific applicability flags (never penalize categories for N/A licences)
    CATEGORY_PROFILES: Dict[str, Dict[str, bool]] = {
        "food": {
            "mrp": True, "batch_number": True, "net_quantity": True,
            "manufacturer": True, "packer": True, "importer": True,
            "mfg_or_pkd_date": True, "licence_registrations": True,  # FSSAI
        },
        "electronics": {
            "mrp": True, "batch_number": True, "net_quantity": True,
            "manufacturer": True, "packer": False, "importer": True,
            "mfg_or_pkd_date": True, "licence_registrations": True,  # BIS CRS R-xxxxxxxx
        },
        "cosmetics": {
            "mrp": True, "batch_number": True, "net_quantity": True,
            "manufacturer": True, "packer": False, "importer": True,
            "mfg_or_pkd_date": True, "licence_registrations": True,  # Mfg Lic / AYUSH / CDSCO
        },
        "footwear": {
            "mrp": True, "batch_number": False, "net_quantity": True,
            "manufacturer": True, "packer": True, "importer": True,
            "mfg_or_pkd_date": True, "licence_registrations": False,
        },
        "watches": {
            "mrp": True, "batch_number": False, "net_quantity": True,
            "manufacturer": True, "packer": False, "importer": True,
            "mfg_or_pkd_date": True, "licence_registrations": False,
        },
        "general": {
            "mrp": True, "batch_number": True, "net_quantity": True,
            "manufacturer": True, "packer": True, "importer": True,
            "mfg_or_pkd_date": True, "licence_registrations": False,
        },
    }

    # --- Regex patterns (English & Hindi/Devanagari) ---
    # 1. MRP, inclusive-of-tax declaration, and currency (with OCR substitution tolerance + USP exclusion)
    # Unit-sale-price rates (e.g. '0.14/g', 'Rs. 0.96/s', '0.73Per9') must never be treated as MRP
    UNIT_RATE_RE = re.compile(
        r"(?:₹|rs\.?|inr|\?)?\s*\d+(?:[.,]\d{1,3})?\s*(?:/\s*(?:g|gm|kg|ml|l|pcs|pc|pack|unit|s|9)|per\s*(?:g|gm|kg|ml|l|[9gs]))\b",
        re.IGNORECASE,
    )
    INCLUSIVE_TAX_RE = re.compile(
        r"(?:\(?\s*(?:incl(?:usive)?\.?|mcl\.?\.)?\s*(?:of\s*)?(?:all\s*)?(?:tax(?:es)?|tai?es|taxe)\)?|"
        r"clusive\s*of\s*a?ll?\s*tax(?:es|e)?|"
        r"सभी\s*कर\s*सहित)",
        re.IGNORECASE,
    )
    # Allows dot-matrix '₹' OCR substitutions immediately attached to MRP (e.g. 'MRP3', 'MRPE')
    MRP_ANCHOR_RE = re.compile(
        r"(?:\bm\.?\s*r\.?\s*p\.?(?=[3e₹\?\s:.\-(]|$)|\bm\.?\s*p\.?\s*p\.?\b|\bmax(?:imum)?\s*retail\s*price|"
        r"अधिकतम\s*खुदरा\s*मूल्य|खुदरा\s*मूल्य)",
        re.IGNORECASE,
    )
    MRP_EXPLICIT_RE = re.compile(
        r"(?:\bm\.?\s*r\.?\s*p\.?|\bm\.?\s*p\.?\s*p\.?\b|\bmax(?:imum)?\s*retail\s*price|"
        r"अधिकतम\s*खुदरा\s*मूल्य|खुदरा\s*मूल्य)"
        r"(?:\s*(?:\([^)\n]{1,35}\)|incl(?:usive)?\.?\s*of\s*all\s*tax(?:es)?))?"
        r"[^0-9₹\n]{0,22}(?:(?<![A-Za-z])rs\.?|(?<![A-Za-z])inr|₹|रु\.?|[3EF\?])?\s*"
        r"([1-9]\d{0,4}(?:,\d{2,3})*(?:[.,]\d{1,2})?)(?!\s*(?:/\s*(?:g|kg|ml|l|s)|per\s*[g9s]|%|g\b|ml\b|kg\b|kcal|mg))",
        re.IGNORECASE,
    )
    MRP_CURRENCY_FALLBACK_RE = re.compile(
        r"(?:₹|(?<![A-Za-z])rs\.?\s*|(?<![A-Za-z])inr\s*)([1-9]\d{0,4}(?:,\d{2,3})*(?:\.\d{1,2})?)"
        r"(?=\s*(?:/-|\(|incl|all\s*tax|only|\n|$))",
        re.IGNORECASE,
    )
    # Recovers MRP printed next to dot-matrix per-gram USP (handles both decimals '05.00 > 0.14/g' and integer '240 (Rs.0.96/s)')
    MRP_DOTMATRIX_PAIRED_RE = re.compile(
        r"(?:₹|N|7|rs\.?)?\s*([1-9]\d{0,3}(?:[.,]\d{2})?)\s*(?:[-–/>±(\s]+)\s*(?:rs\.?|₹)?\s*0\.\d{1,3}\s*(?:/\s*[g9s]|per\s*[g9s])",
        re.IGNORECASE,
    )

    # 2. Batch / Lot number (reject stop-words, pure decimal floats, & date strings; allow internal dots like 37A.M2)
    BATCH_STOPWORDS = {"CODE", "NUMBER", "NO", "DATE", "EXP", "EXPIRY", "MFG", "MFD", "PKD", "USE", "BEST", "BEFORE", "DETAILS", "BELOW", "REFER", "BOTTOM", "READ"}
    BATCH_RE = re.compile(
        r"\b(?:batch(?:\s*(?:no\.?|code))?|lot(?:\s*no\.?|n\.?)?|b\.?\s*no\.?|bn|बैच\s*(?:सं\.?|न\.?)|लॉट\s*सं\.?)"
        r"(?:\s*\([^)\n]{1,20}\))?"
        r"\s*[:.\-#\n]{0,5}\s*([A-Z0-9][A-Z0-9./\-]{2,20})",
        re.IGNORECASE,
    )

    # 3. Net Quantity / Net Weight / Net Content (prioritizes total weight '200 g' in '4 N x 50 g = 200 g')
    NET_QTY_MULTIPACK_RE = re.compile(
        r"(?:net\s*(?:qty\.?|quantity|wt\.?|weight)[^=\n]{0,30}=\s*)"
        r"(\d+(?:\.\d+)?\s*(?:ml|mL|g|gm|gms|kg|l|L))\b",
        re.IGNORECASE,
    )
    NET_QTY_EXPLICIT_RE = re.compile(
        r"(?:(?:net[\s\n]+)?(?:qty\.?|quantity|uantity|wt\.?|weight|content|vol\.?|volume)|"
        r"नेट\s*(?:वज़न|वजन|मात्रा)|शुद्ध\s*(?:भार|मात्रा))(?:\s*\([^)\n]{1,20}\))?\s*[:.\-\n]{0,8}\s*"
        r"(\d+(?:\.\d+)?\s*(?:ml|mL|g|gm|gms|kg|kilo\s*gram|l|L|litres?|ltr|tablets?|capsules?|pcs|pieces|pack|n|units?|pairs?|ग्राम|किग्रा|किलो\s*ग्राम|मिली|मि\.?ली\.?))\b",
        re.IGNORECASE,
    )
    NET_QTY_BEFORE_RE = re.compile(
        r"(\d+(?:\.\d+)?\s*(?:ml|mL|g|gm|gms|kg|l|L|n|units?|pairs?))\s*\n\s*(?:net\s*(?:qty\.?|quantity|wt\.?|weight))",
        re.IGNORECASE,
    )
    NET_QTY_UNIT_RE = re.compile(
        r"\b(\d+(?:\.\d+)?\s*(?:ml|mL|gms?|kg|litres?|ltr|tablets?|capsules?|pairs?))\b"
        r"(?!\s*(?:water\s*resist|depth|battery|mah|mg))",
        re.IGNORECASE,
    )

    # 4. Manufacturer vs Marketer (explicit manufacturer checked first so marketer does not mask factory entity)
    MFG_ONLY_RE = re.compile(
        r"(?:manufactured(?:\s*(?:&|and)\s*packed)?\s*by|mfd\.?\s*(?:&|and)?\s*(?:pkd\.?\s*)?by|mfg\.?\s*by|mig\.?\s*by|निर्माता)"
        r"\s*[:.\-]?\s*([A-Za-z0-9\u0900-\u097F][^\n]{3,120}(?:\n[^\n]{4,90})?)",
        re.IGNORECASE,
    )
    MFG_ENTITY_RE = re.compile(
        r"(?:manufactured(?:\s*(?:&|and)\s*packed)?\s*by|mfd\.?\s*(?:&|and)?\s*(?:pkd\.?\s*)?by|mfg\.?\s*by|mig\.?\s*by|mkt\.?\s*by|marketed\s*by|निर्माता)"
        r"\s*[:.\-]?\s*([A-Za-z0-9\u0900-\u097F][^\n]{3,120}(?:\n[^\n]{4,90})?)",
        re.IGNORECASE,
    )

    # 5. Packer
    PACKER_ENTITY_RE = re.compile(
        r"(?:packed\s*(?:and\s*marketed\s*)?by|pkd\.?\s*by|packager|पैकर)\s*[:.\-]?\s*([^\n]{4,140})",
        re.IGNORECASE,
    )

    # 6. Importer
    IMPORTER_ENTITY_RE = re.compile(
        r"(?:imported\s*(?:and\s*marketed\s*)?by|importer|आयातक)\s*[:.\-]?\s*([^\n]{4,140})",
        re.IGNORECASE,
    )

    # 7. Manufacturing / Packing Date & Expiry / Use By Date
    MFG_DATE_RE = re.compile(
        r"(?:mfg\.?\s*(?:date|dt\.?)?|mfd\.?(?:\s*date)?|pkd\.?\s*(?:date|dt\.?|on)?|"
        r"date\s*of\s*(?:mfg\.?|manufacture|packing|packaging|pkd\.?)|निर्माण\s*तिथि|पैकिंग\s*तिथि)"
        r"(?:\s*\([^)\n]{1,25}\))?\s*[:.\-\n]{0,6}\s*"
        r"(\d{1,2}\s+(?:JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)[A-Z]*\s+\d{2,4}|"
        r"(?:0?[1-9]|[12]\d|3[01])[/\-.](?:0?[1-9]|1[0-2])[/\-.](?:20\d{2}|\d{2})|"
        r"(?:0?[1-9]|1[0-2])[/\-](?:20[123]\d|[123]\d)|"
        r"(?:JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)[A-Z]*[\s/\-']*(?:20\d{2}|\d{2}))\b",
        re.IGNORECASE,
    )
    EXPIRY_DATE_RE = re.compile(
        r"(?:use\s*by|exp(?:iry)?\.?\s*(?:date|dt\.?)?|best\s*before)\s*[:.\-\n]{0,6}\s*"
        r"(\d{1,2}\s+(?:JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)[A-Z]*\s+\d{2,4}|"
        r"(?:0?[1-9]|[12]\d|3[01])[/\-.](?:0?[1-9]|1[0-2])[/\-.](?:20\d{2}|\d{2})|"
        r"(?:0?[1-9]|1[0-2])[/\-](?:20[123]\d|[123]\d))",
        re.IGNORECASE,
    )

    # 8. Licences / Registrations (handles 'LIC.N0.' OCR zero substitution & 14-digit FSSAI)
    FSSAI_RE = re.compile(r"(?:fssai\s*(?:lic(?:ence|ense)?\.?\s*(?:n[o0]\.?)?)?|lic[.,]?\s*n[o0]\.?)\s*[:.\-#]?\s*(\d{14})\b", re.IGNORECASE)
    FSSAI_PARTIAL_RE = re.compile(r"(?:fssai\s*(?:lic(?:ence|ense)?\.?\s*(?:n[o0]\.?)?)?|lic[.,]?\s*n[o0]\.?)\s*[:.\-#]?\s*(\d{8,13})\b", re.IGNORECASE)
    BIS_CRS_RE = re.compile(r"\b(R-\d{7,9})\b")
    ISI_CML_RE = re.compile(r"\b(CM/L-\d{7,10})\b", re.IGNORECASE)
    AYUSH_RE = re.compile(r"\b([A-Za-z]{2,10}/Ayu(?:r)?-[A-Z0-9/\-]{3,16})\b|(?:ayush\s*(?:lic\.?\s*no\.?)?|mfg\.?\s*lic\.?\s*no\.?)\s*[:.\-#\s]*([A-Z][A-Z0-9/\-]{4,24})", re.IGNORECASE)

    # SKU / Model, Brand Name & Product Name (auxiliary packaging cues)
    SKU_MODEL_RE = re.compile(
        r"\b(?:model(?:\s*no\.?)?|sku|item\s*code|art(?:icle)?\s*no\.?|style\s*(?:code|no\.?)?)\s*[:.\-]?\s*([A-Z0-9][A-Z0-9/\-]{2,20})",
        re.IGNORECASE,
    )
    BRAND_EXPLICIT_RE = re.compile(
        r"\b(?:brand(?:\s*name)?|trademark|tm)\s*[:.\-]\s*([A-Za-z0-9][A-Za-z0-9 &'\-\.]{1,40})(?=\n|$|[|,;])",
        re.IGNORECASE,
    )
    KNOWN_PACKAGING_BRANDS = [
        "Britannia", "Parle", "Amul", "Nestle", "Maggi", "Cadbury", "Dabur", "Patanjali",
        "Himalaya", "Nivea", "Garnier", "Cetaphil", "Minimalist", "Plum", "Mamaearth",
        "Brooke Bond", "Red Label", "Lipton", "Taj Mahal", "Nescafe", "Bru", "Bournvita", "Horlicks", "Kissan",
        "Haldiram", "Sunfeast", "Aashirvaad", "Tata", "Saffola", "Fortune", "Surf Excel",
        "Ariel", "Tide", "Dettol", "Savlon", "Colgate", "Pepsodent", "Sensodyne",
        "Nike", "Adidas", "Puma", "Reebok", "Bata", "Red Tape", "Campus", "Sparx", "Bruton", "Woodland", "Wildcraft", "Asian",
        "Titan", "Sonata", "Fastrack", "Casio", "Timex", "boAt", "Sony", "JBL",
        "Samsung", "Apple", "OnePlus", "Realme", "Noise", "Fire-Boltt", "Zebronics",
        "Kiehls", "L'Oreal", "Maybelline", "Lakme", "Nykaa", "Ponds", "Vaseline",
    ]
    PRODUCT_NAME_EXPLICIT_RE = re.compile(
        r"\b(?:product(?:\s*name)?|item\s*name|commodity|generic\s*name|name\s*of\s*commodity)\s*[:.\-]\s*([A-Za-z0-9][^\n]{3,80})",
        re.IGNORECASE,
    )
    COUNTRY_OF_ORIGIN_RE = re.compile(
        r"(?:\bcountry\s*of\s*origin\s*[:.\-]?\s*([A-Za-z][A-Za-z\s]{2,28})|\bmade\s+in\s+(India|Vietnam|China|Indonesia|Bangladesh|Germany|USA|U\.S\.A\.?|Japan|Taiwan|Thailand|Malaysia|Italy|Spain|Turkey)\b)",
        re.IGNORECASE,
    )

    @staticmethod
    def _parse_calendar_date(date_str: Optional[str]) -> Tuple[Optional[Tuple[int, int, int]], bool]:
        """
        Parses common Indian packaging date formats into (year, month, day) plus incomplete flag.
        Returns (None, False) when unparseable; returns ((y, m, 1), True) when day is omitted (MM/YYYY).
        """
        if not date_str:
            return None, False
        s = date_str.strip().upper()
        months_map = {"JAN": 1, "FEB": 2, "MAR": 3, "APR": 4, "MAY": 5, "JUN": 6, "JUL": 7, "AUG": 8, "SEP": 9, "OCT": 10, "NOV": 11, "DEC": 12}
        m_named = re.match(r"^(\d{1,2})\s+([A-Z]{3,9})\s+(\d{2,4})$", s)
        if m_named:
            mon_key = m_named.group(2)[:3]
            if mon_key in months_map:
                d = int(m_named.group(1))
                m = months_map[mon_key]
                y = int(m_named.group(3)) + (2000 if len(m_named.group(3)) == 2 else 0)
                if 1 <= d <= 31:
                    return (y, m, d), False
        m_full = re.match(r"^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})$", s)
        if m_full:
            d, m, y_raw = int(m_full.group(1)), int(m_full.group(2)), m_full.group(3)
            y = int(y_raw) + (2000 if len(y_raw) == 2 else 0)
            if 1 <= m <= 12 and 1 <= d <= 31:
                return (y, m, d), False
        m_my = re.match(r"^(\d{1,2})[/\-](\d{2,4})$", s)
        if m_my:
            m, y_raw = int(m_my.group(1)), m_my.group(2)
            y = int(y_raw) + (2000 if len(y_raw) == 2 else 0)
            if 1 <= m <= 12:
                return (y, m, 1), True
        m_mony = re.match(r"^([A-Z]{3,9})[\s/\-']*(\d{2,4})$", s)
        if m_mony and m_mony.group(1)[:3] in months_map:
            y_raw = m_mony.group(2)
            y = int(y_raw) + (2000 if len(y_raw) == 2 else 0)
            return (y, months_map[m_mony.group(1)[:3]], 1), True
        return None, False

    @staticmethod
    def _validate_fssai_structure(digits: str) -> bool:
        """Checks 14-digit FSSAI prefix sanity (central/state code 10..23 or 100..239)."""
        if not re.fullmatch(r"\d{14}", digits or ""):
            return False
        prefix2 = int(digits[:2])
        return prefix2 in range(10, 24) or prefix2 == 30 or prefix2 in (11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23)

    @staticmethod
    def _compute_reliability_band(validation_status: str, conf: float) -> str:
        if validation_status == "AMBIGUOUS_MULTIPLE_CANDIDATES":
            return "AMBIGUOUS"
        if validation_status in ("NOT_VISIBLE_ON_IMAGE", "NOT_APPLICABLE_FOR_CATEGORY", "INVALID_VALUE", "EXTRACTED_UNVERIFIED_FORMAT"):
            return "UNVERIFIED"
        if validation_status == "UNREADABLE_LOW_CONFIDENCE" or conf < 0.55:
            return "LOW_DEGRADED_CROP"
        if validation_status == "EXTRACTED_AND_FORMAT_VALIDATED" and conf >= 0.85:
            return "HIGH_CORROBORATED"
        return "MEDIUM_HEURISTIC"

    @classmethod
    def _resolve_profile(cls, category: Optional[str]) -> Dict[str, bool]:
        c = (category or "").lower()
        if any(k in c for k in ["food", "grocery", "snack", "beverage", "noodle", "tea", "spice", "nutrition", "dairy", "oil", "atta"]):
            return cls.CATEGORY_PROFILES["food"]
        if any(k in c for k in ["electron", "audio", "headphone", "earphone", "charger", "phone", "laptop", "smartwatch"]):
            return cls.CATEGORY_PROFILES["electronics"]
        if any(k in c for k in ["cosmetic", "beauty", "skin", "hair", "ayurved", "soap", "cream", "face wash", "shampoo"]):
            return cls.CATEGORY_PROFILES["cosmetics"]
        if any(k in c for k in ["foot", "shoe", "sneaker", "boot", "sandal"]):
            return cls.CATEGORY_PROFILES["footwear"]
        if "watch" in c:
            return cls.CATEGORY_PROFILES["watches"]
        return cls.CATEGORY_PROFILES["general"]

    @staticmethod
    def _find_best_bbox_and_conf(
        match_snippet: str,
        lines: List[Dict[str, Any]],
        fallback_conf: float,
    ) -> Tuple[Optional[List[float]], float]:
        if not match_snippet or not lines:
            return None, fallback_conf
        needle = match_snippet.strip().lower()
        for line in lines:
            ltxt = str(line.get("text", "")).lower()
            if needle in ltxt or any(tok in ltxt for tok in needle.split() if len(tok) >= 3):
                bbox = line.get("bbox")
                conf = float(line.get("confidence", fallback_conf))
                return bbox, conf
        return None, fallback_conf

    @staticmethod
    def _build_spatial_pairs_text(lines: List[Dict[str, Any]]) -> str:
        """
        Reconstructs spatially aligned key-value pairs from bounding boxes ([x, y, w, h])
        without corrupting the original raw OCR text. Handles:
        - Horizontally aligned columns where unrelated columns intervene vertically
        - Stacked columnar headers where value sits directly above/below in same x-band
        """
        if not lines or len(lines) < 2:
            return ""
        anchor_re = re.compile(
            r"(?:\bm\.?\s*r\.?\s*p|\bmax(?:imum)?\s*retail|\bbatch|\bbn\b|\bcode\b|\blot|"
            r"\bpkd|\bmfd|\bmfg|\bdate\s*of|\buse\s*by|\bnet\s*(?:wt|weight|qty|quantity)|\blic[.,]?\s*n[o0])",
            re.IGNORECASE,
        )
        pairs: List[str] = []
        valid_lines = [l for l in lines if isinstance(l.get("bbox"), list) and len(l["bbox"]) == 4 and str(l.get("text", "")).strip()]
        for i, a in enumerate(valid_lines):
            atxt = str(a["text"]).strip()
            if not anchor_re.search(atxt):
                continue
            ax, ay, aw, ah = [float(v) for v in a["bbox"]]
            acx, acy = ax + aw * 0.5, ay + ah * 0.5
            right_cands = []
            vert_cands = []
            for j, b in enumerate(valid_lines):
                if i == j:
                    continue
                btxt = str(b["text"]).strip()
                bx, by, bw, bh = [float(v) for v in b["bbox"]]
                bcx, bcy = bx + bw * 0.5, by + bh * 0.5
                # Same visual row to the right (closest x)
                if abs(bcy - acy) <= max(16.0, 0.75 * max(ah, bh)) and bx > ax + aw * 0.4:
                    right_cands.append((bx - (ax + aw), btxt))
                # Stacked immediately above or below in overlapping/nearby x column
                x_dist = max(0.0, max(ax, bx) - min(ax + aw, bx + bw))
                dy = bcy - acy
                if x_dist <= max(45.0, 0.5 * max(aw, bw)) and -max(30.0, 2.2 * ah) <= dy <= max(55.0, 3.5 * ah):
                    vert_cands.append((abs(dy), btxt))
            if right_cands:
                right_cands.sort(key=lambda t: t[0])
                pairs.append(f"{atxt} {right_cands[0][1]}")
            if vert_cands:
                vert_cands.sort(key=lambda t: t[0])
                for _, vtxt in vert_cands[:2]:
                    pairs.append(f"{atxt} {vtxt}")
        return "\n".join(pairs)

    @classmethod
    def extract(
        cls,
        raw_text: str,
        lines: Optional[List[Dict[str, Any]]] = None,
        source_image_sha256: str = "",
        ocr_engine: str = "NONE",
        ocr_model_version: str = "0.0.0",
        overall_ocr_confidence: float = 0.0,
        category: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Extracts normalized statutory fields with full provenance without inventing missing values."""
        ts = datetime.datetime.now(datetime.timezone.utc).isoformat()
        lines = lines or []
        clean = unicodedata.normalize("NFC", raw_text or "").strip()
        spatial_pairs = cls._build_spatial_pairs_text(lines)
        search_corpus = f"{clean}\n{spatial_pairs}".strip() if spatial_pairs else clean
        profile = cls._resolve_profile(category)

        def build_field(
            name: str,
            raw_match: Optional[str],
            normalized: Optional[str],
            validated_format: bool,
            currency: Optional[str] = None,
            override_status: Optional[str] = None,
            candidate_values: Optional[List[str]] = None,
            validation_notes: Optional[List[str]] = None,
        ) -> StatutoryFieldEvidence:
            applicable = profile.get(name, True)
            if not clean:
                return StatutoryFieldEvidence(
                    field_name=name,
                    applicable_for_category=applicable,
                    raw_extracted_text=None,
                    normalized_value=None,
                    currency=None,
                    source_image_sha256=source_image_sha256,
                    ocr_engine=ocr_engine,
                    ocr_model_version=ocr_model_version,
                    confidence=0.0,
                    bounding_box=None,
                    validation_status="NOT_APPLICABLE_FOR_CATEGORY" if not applicable else "NOT_VISIBLE_ON_IMAGE",
                    extraction_timestamp=ts,
                    candidate_values=None,
                    calibrated_confidence=None,
                    reliability_band="UNVERIFIED",
                    validation_notes=validation_notes,
                )

            if override_status in ("AMBIGUOUS_MULTIPLE_CANDIDATES", "INVALID_VALUE") or (
                override_status == "EXTRACTED_UNVERIFIED_FORMAT" and normalized is None
            ):
                bbox, conf = cls._find_best_bbox_and_conf(raw_match or "", lines, overall_ocr_confidence)
                return StatutoryFieldEvidence(
                    field_name=name,
                    applicable_for_category=applicable,
                    raw_extracted_text=raw_match,
                    normalized_value=None,
                    currency=currency,
                    source_image_sha256=source_image_sha256,
                    ocr_engine=ocr_engine,
                    ocr_model_version=ocr_model_version,
                    confidence=round(float(conf), 4),
                    bounding_box=bbox,
                    validation_status=override_status,
                    extraction_timestamp=ts,
                    candidate_values=candidate_values,
                    calibrated_confidence=None,
                    reliability_band=cls._compute_reliability_band(override_status, conf),
                    validation_notes=validation_notes,
                )

            if normalized is None:
                return StatutoryFieldEvidence(
                    field_name=name,
                    applicable_for_category=applicable,
                    raw_extracted_text=raw_match,
                    normalized_value=None,
                    currency=None,
                    source_image_sha256=source_image_sha256,
                    ocr_engine=ocr_engine,
                    ocr_model_version=ocr_model_version,
                    confidence=0.0,
                    bounding_box=None,
                    validation_status="NOT_APPLICABLE_FOR_CATEGORY" if not applicable else "NOT_VISIBLE_ON_IMAGE",
                    extraction_timestamp=ts,
                    candidate_values=candidate_values,
                    calibrated_confidence=None,
                    reliability_band="UNVERIFIED",
                    validation_notes=validation_notes,
                )

            bbox, conf = cls._find_best_bbox_and_conf(raw_match or normalized, lines, overall_ocr_confidence)
            if override_status:
                v_status = override_status
            elif conf < 0.45:
                v_status = "UNREADABLE_LOW_CONFIDENCE"
            elif validated_format:
                v_status = "EXTRACTED_AND_FORMAT_VALIDATED"
            else:
                v_status = "EXTRACTED_UNVERIFIED_FORMAT"

            return StatutoryFieldEvidence(
                field_name=name,
                applicable_for_category=applicable,
                raw_extracted_text=raw_match,
                normalized_value=normalized,
                currency=currency,
                source_image_sha256=source_image_sha256,
                ocr_engine=ocr_engine,
                ocr_model_version=ocr_model_version,
                confidence=round(float(conf), 4),
                bounding_box=bbox,
                validation_status=v_status,
                extraction_timestamp=ts,
                candidate_values=candidate_values,
                calibrated_confidence=None,
                reliability_band=cls._compute_reliability_band(v_status, conf),
                validation_notes=validation_notes,
            )

        # Helper to parse candidate numeric strings safely without matching dates, phones, pin codes, or unit rates
        def _clean_price_candidate(num_s: str, full_ctx: str = "") -> Optional[float]:
            s_norm = num_s.replace(",", "." if re.fullmatch(r"\d{1,4},\d{2}", num_s.strip()) else "").strip()
            try:
                val = float(s_norm)
            except ValueError:
                return None
            if not (1.0 <= val <= 200000.0):
                return None
            # Reject years (1900-2099 without decimals) or PIN-like integers unless formatted clearly
            if "." not in s_norm and (1900 <= int(val) <= 2099 or val >= 100000):
                return None
            return val

        # Strip explicit unit-sale-price spans when scanning fallback currency prices
        clean_no_usp = cls.UNIT_RATE_RE.sub(" [USP] ", search_corpus)

        # 1. MRP and currency (explicit anchor -> dot-matrix/tax-inclusive paired -> strict currency fallback)
        mrp_raw, mrp_norm, mrp_valid, mrp_curr = None, None, False, None
        mrp_override_status: Optional[str] = None
        mrp_candidates: Dict[str, str] = {}  # formatted -> raw snippet

        for mm in cls.MRP_EXPLICIT_RE.finditer(search_corpus):
            raw_m = mm.group(0).strip()
            num_s = mm.group(1)
            # Ignore placeholders like 'MRP ₹(Incl. of all taxes), Unit Sale Price ₹' catching unrelated digits later
            if "see the bottom" in raw_m.lower() or "see below" in raw_m.lower() or "[usp]" in raw_m.lower():
                continue
            val = _clean_price_candidate(num_s, raw_m)
            if val is not None:
                # Guard against bare single-digit noise (e.g. recycling code '7') unless currency symbol or decimal is present
                has_curr_or_dec = bool(re.search(r"(?:₹|rs\.?|inr|\.\d{2}|/-)", raw_m, re.IGNORECASE))
                if val < 10.0 and not has_curr_or_dec:
                    continue
                fmt = f"₹{val:.2f}" if "." in num_s or "," in num_s else f"₹{int(val)}.00"
                mrp_candidates.setdefault(fmt, raw_m)

        # Columnar / window fallback around explicit MRP anchor (e.g. 'MRP3 \n Incl. of all taxes \n 240' or '240 (Rs.0.96/s) \n MRP3')
        if not mrp_candidates:
            for anc in cls.MRP_ANCHOR_RE.finditer(clean_no_usp):
                tail = clean_no_usp[anc.end():anc.end() + 95]
                head = clean_no_usp[max(0, anc.start() - 55):anc.start()]
                if "see the bottom" in tail.lower() or "see below" in tail.lower():
                    continue
                for seg in (tail, head):
                    pm = re.search(
                        r"(?:^|[\s:₹\-3E])([1-9]\d{0,4}(?:[.,]\d{2})?)(?=\s*(?:incl|\[usp\]|/|\n|\(|$))",
                        seg,
                        re.IGNORECASE,
                    )
                    if pm:
                        # Exclude date numbers like 09/03/26 or percentages
                        span_after = seg[pm.end():pm.end() + 8]
                        span_before = seg[max(0, pm.start() - 4):pm.start() + 1]
                        if re.match(r"\s*[/\-]\s*\d", span_after) or re.search(r"[/\-]\s*$", span_before) or span_after.lstrip().startswith("%"):
                            continue
                        val = _clean_price_candidate(pm.group(1))
                        if val is not None and (val >= 10.0 or "." in pm.group(1)):
                            fmt = f"₹{val:.2f}"
                            mrp_candidates.setdefault(fmt, seg[pm.start():pm.end()].strip())
                            break

        # Tier 2: Dot-matrix paired unit-price ('05.00 > 0.14/g', '240 (Rs.0.96/s)', 'N145,00-0.73Per9') OR damaged Inclusive-of-tax anchor
        if not mrp_candidates:
            for pm in cls.MRP_DOTMATRIX_PAIRED_RE.finditer(search_corpus):
                val = _clean_price_candidate(pm.group(1))
                if val is not None and val >= 2.0:
                    fmt = f"₹{val:.2f}"
                    mrp_candidates.setdefault(fmt, pm.group(0).strip())

        if not mrp_candidates:
            for tax_m in cls.INCLUSIVE_TAX_RE.finditer(clean_no_usp):
                ctx_before = clean_no_usp[max(0, tax_m.start() - 60):tax_m.start()]
                ctx_after = clean_no_usp[tax_m.end():tax_m.end() + 60]
                for seg in (ctx_before, ctx_after):
                    for dm in re.finditer(r"(?:₹|rs\.?|mpp\.?|m\.?\s*r\.?\s*p\.?)?\s*\b([1-9]\d{0,4}\.\d{2})\b(?!\s*(?:/\s*[a-z]|%))", seg, re.IGNORECASE):
                        val = _clean_price_candidate(dm.group(1))
                        if val is not None and val >= 2.0:
                            fmt = f"₹{val:.2f}"
                            mrp_candidates.setdefault(fmt, f"{dm.group(0).strip()} ({tax_m.group(0).strip()})")

        # Tier 3: Strict currency symbol fallback (rejects single-digit un-anchored noise like '?7' / '₹7')
        if not mrp_candidates:
            for cm in cls.MRP_CURRENCY_FALLBACK_RE.finditer(clean_no_usp):
                val = _clean_price_candidate(cm.group(1))
                if val is not None and (val >= 10.0 or "." in cm.group(1)):
                    fmt = f"₹{val:.2f}"
                    mrp_candidates.setdefault(fmt, cm.group(0).strip())

        if len(mrp_candidates) == 1:
            only_fmt, only_raw = next(iter(mrp_candidates.items()))
            mrp_raw = only_raw
            mrp_norm = only_fmt
            mrp_curr = "INR"
            mrp_valid = True
        elif len(mrp_candidates) > 1:
            # Never silently guess one price when multiple genuinely distinct price figures compete
            mrp_raw = " | ".join(mrp_candidates.values())
            mrp_norm = None
            mrp_curr = "INR"
            mrp_override_status = "AMBIGUOUS_MULTIPLE_CANDIDATES"

        # Explicit Inclusive-of-all-taxes metadata
        tax_m = cls.INCLUSIVE_TAX_RE.search(clean)
        tax_raw = tax_m.group(0).strip() if tax_m else None
        tax_norm = "Inclusive of all taxes" if tax_m else None
        tax_valid = bool(tax_m)

        # 2. Batch / Lot number (reject stop-words, pure floats, & dates; uses spatial pairs too)
        batch_raw, batch_norm, batch_valid = None, None, False
        for bm in cls.BATCH_RE.finditer(search_corpus):
            cand = bm.group(1).strip(" .,:;-")
            if (
                cand.upper() not in cls.BATCH_STOPWORDS
                and re.search(r"\d", cand)
                and not re.fullmatch(r"\d{1,2}[/-]\d{1,2}[/-]\d{2,4}", cand)
                and not re.fullmatch(r"\d+(?:\.\d+)?", cand)
            ):
                batch_raw = bm.group(0).strip()
                batch_norm = cand
                batch_valid = len(cand) >= 3
                break
        if batch_norm is None:
            # Columnar header fallback (e.g. 'BN' or 'Lot No.' / 'CODE:' followed within 100 chars by alphanumeric batch code)
            hdr = re.search(r"\b(?:batch\s*(?:\([^)\n]{1,18}\)\s*)?(?:no\.?)?|lot(?:\s*no\.?|n\.?)?|b\.?\s*no\.?|bn|code)\b", search_corpus, re.IGNORECASE)
            if hdr:
                window = search_corpus[hdr.end():hdr.end() + 100]
                code_m = re.search(r"\b(?=[A-Z0-9.]*\d)(?=[A-Z0-9.]*[A-Z])[A-Z0-9][A-Z0-9.\-]{3,14}\b", window)
                if code_m:
                    batch_raw = code_m.group(0).strip(".")
                    batch_norm = batch_raw
                    batch_valid = True

        # 3. Net Quantity (multipack total > explicit after/before > unit fallback)
        qty_raw, qty_norm, qty_valid = None, None, False
        m = cls.NET_QTY_MULTIPACK_RE.search(search_corpus) or cls.NET_QTY_EXPLICIT_RE.search(search_corpus) or cls.NET_QTY_BEFORE_RE.search(search_corpus)
        if not m and "water resist" not in clean.lower():
            m = cls.NET_QTY_UNIT_RE.search(clean)
        if m:
            qty_raw = m.group(0).strip()
            qty_norm = re.sub(r"\s+", " ", m.group(1).strip())
            qty_valid = True

        # 4. Manufacturer (prioritize explicit manufacturer before marketer/corporate-entity fallback)
        mfg_raw, mfg_norm, mfg_valid = None, None, False
        m = cls.MFG_ONLY_RE.search(clean) or cls.MFG_ENTITY_RE.search(clean)
        if m:
            mfg_raw = m.group(0).strip()
            mfg_norm = re.sub(r"\s+", " ", m.group(1)).strip(" .,:;-")
            mfg_valid = len(mfg_norm) >= 4
        else:
            corp_m = re.search(
                r"\b([A-Z][A-Za-z0-9 &'\-\.]{2,50}\s+(?:Private\s+Limited|Pvt\.?\s+Ltd\.?|Limited|LLP))\b",
                clean,
            )
            if corp_m:
                mfg_raw = corp_m.group(0).strip()
                mfg_norm = re.sub(r"\s+", " ", corp_m.group(1)).strip(" .,:;-")
                mfg_valid = len(mfg_norm) >= 6

        # 5. Packer
        pk_raw, pk_norm, pk_valid = None, None, False
        m = cls.PACKER_ENTITY_RE.search(clean)
        if m:
            pk_raw = m.group(0).strip()
            pk_norm = m.group(1).strip(" .,:;-")
            pk_valid = len(pk_norm) >= 4

        # 6. Importer
        imp_raw, imp_norm, imp_valid = None, None, False
        m = cls.IMPORTER_ENTITY_RE.search(clean)
        if m:
            imp_raw = m.group(0).strip()
            imp_norm = m.group(1).strip(" .,:;-")
            imp_valid = len(imp_norm) >= 4

        # 7. Manufacturing / Packing date & Expiry / Use By Date (supports spatial & before/after windows)
        dt_raw, dt_norm, dt_valid = None, None, False
        m = cls.MFG_DATE_RE.search(search_corpus)
        if m:
            dt_raw = m.group(0).strip()
            dt_norm = m.group(1).strip()
            dt_valid = len(dt_norm) >= 4
        else:
            dt_hdr = re.search(r"\b(?:mfg\.?\s*date|mfd\.?|pkd\.?|date\s*of\s*packaging)\b", search_corpus, re.IGNORECASE)
            if dt_hdr:
                window = search_corpus[max(0, dt_hdr.start() - 60):dt_hdr.end() + 100]
                all_dates = re.findall(
                    r"\b((?:0?[1-9]|[12]\d|3[01])[/\-](?:0?[1-9]|1[0-2])[/\-](?:20\d{2}|\d{2})|\d{1,2}\s+(?:JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)[A-Z]*\s+\d{2,4})\b",
                    window,
                    re.IGNORECASE,
                )
                if all_dates:
                    months_map = {"JAN": 1, "FEB": 2, "MAR": 3, "APR": 4, "MAY": 5, "JUN": 6, "JUL": 7, "AUG": 8, "SEP": 9, "OCT": 10, "NOV": 11, "DEC": 12}

                    # Prefer earliest date when Mfg + Use By appear together in a tabular strip
                    def _date_sort_key(ds: str) -> Tuple[int, int, int]:
                        parts = re.findall(r"\d+", ds)
                        mon_m = re.search(r"\b(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)", ds, re.IGNORECASE)
                        if mon_m and len(parts) >= 2:
                            yr = int(parts[-1]) + (2000 if len(parts[-1]) == 2 else 0)
                            return (yr, months_map[mon_m.group(1).upper()], int(parts[0]))
                        if len(parts) >= 3:
                            yr = int(parts[-1]) + (2000 if len(parts[-1]) == 2 else 0)
                            return (yr, int(parts[1]), int(parts[0]))
                        return (9999, 99, 99)

                    chosen_dt = min(all_dates, key=_date_sort_key)
                    dt_raw = chosen_dt
                    dt_norm = chosen_dt
                    dt_valid = True

        exp_raw, exp_norm, exp_valid = None, None, False
        exp_m = cls.EXPIRY_DATE_RE.search(search_corpus)
        if exp_m:
            exp_raw = exp_m.group(0).strip()
            exp_norm = exp_m.group(1).strip()
            exp_valid = len(exp_norm) >= 4

        # Cross-validate mfg_or_pkd_date <= expiry_or_best_before and flag incomplete/ambiguous dates
        dt_notes: List[str] = []
        exp_notes: List[str] = []
        dt_override: Optional[str] = None
        exp_override: Optional[str] = None
        dt_candidates: Optional[List[str]] = [dt_norm] if dt_norm else None
        exp_candidates: Optional[List[str]] = [exp_norm] if exp_norm else None

        dt_parsed, dt_incomplete = cls._parse_calendar_date(dt_norm)
        exp_parsed, exp_incomplete = cls._parse_calendar_date(exp_norm)
        if dt_incomplete and dt_norm:
            dt_valid = False
            dt_override = "EXTRACTED_UNVERIFIED_FORMAT"
            dt_notes.append("INCOMPLETE_DATE_DAY_MISSING")
        if exp_incomplete and exp_norm:
            exp_valid = False
            exp_override = "EXTRACTED_UNVERIFIED_FORMAT"
            exp_notes.append("INCOMPLETE_DATE_DAY_MISSING")
        if dt_parsed and exp_parsed and not dt_incomplete and not exp_incomplete and dt_parsed > exp_parsed:
            dt_valid = False
            exp_valid = False
            dt_override = "EXTRACTED_UNVERIFIED_FORMAT"
            exp_override = "EXTRACTED_UNVERIFIED_FORMAT"
            dt_candidates = [dt_norm or "", exp_norm or ""]
            exp_candidates = [dt_norm or "", exp_norm or ""]
            dt_norm = None
            exp_norm = None
            dt_notes.append("CHRONOLOGICAL_CONFLICT_MFG_AFTER_EXPIRY")
            exp_notes.append("CHRONOLOGICAL_CONFLICT_MFG_AFTER_EXPIRY")

        # 8. Licences / Registrations (collect valid FSSAI/BIS/ISI/AYUSH IDs + preserve partial/invalid candidates)
        lic_parts_raw, lic_parts_norm, lic_all_candidates, lic_notes = [], [], [], []
        seen_lic_vals = set()
        for pat, prefix in [
            (cls.FSSAI_RE, "FSSAI"),
            (cls.BIS_CRS_RE, "BIS_CRS"),
            (cls.ISI_CML_RE, "ISI"),
            (cls.AYUSH_RE, "MFG_LIC"),
        ]:
            for lm in pat.finditer(clean):
                val = next((g for g in lm.groups() if g), "").strip()
                if not val or val in seen_lic_vals:
                    continue
                seen_lic_vals.add(val)
                lic_all_candidates.append(f"{prefix}: {val}" if prefix not in val.upper() else val)
                if prefix == "FSSAI" and not cls._validate_fssai_structure(val):
                    lic_notes.append(f"UNVERIFIED_FSSAI_PREFIX:{val}")
                    continue
                lic_parts_raw.append(lm.group(0).strip())
                lic_parts_norm.append(f"{prefix}: {val}" if prefix not in val.upper() else val)

        # Preserve truncated 8..13 digit FSSAI candidates cleanly without discarding evidence
        for plm in cls.FSSAI_PARTIAL_RE.finditer(clean):
            pval = plm.group(1).strip()
            if pval and pval not in seen_lic_vals and not any(pval in v for v in seen_lic_vals):
                seen_lic_vals.add(pval)
                lic_all_candidates.append(f"FSSAI_TRUNCATED: {pval}")
                lic_notes.append("TRUNCATED_FSSAI_LENGTH_UNDER_14_DIGITS")

        lic_override: Optional[str] = None
        if lic_parts_norm:
            lic_raw = " | ".join(lic_parts_raw)
            lic_norm = " | ".join(lic_parts_norm)
            lic_valid = True
        elif lic_all_candidates:
            lic_raw = " | ".join(lic_all_candidates)
            lic_norm = None
            lic_valid = False
            lic_override = "EXTRACTED_UNVERIFIED_FORMAT"
        else:
            lic_raw, lic_norm, lic_valid = None, None, False

        # Auxiliary SKU / Model, Brand Name & Product Name
        sku_m = cls.SKU_MODEL_RE.search(clean)
        sku_or_model = sku_m.group(1).strip() if sku_m else None

        brand_raw, brand_norm, brand_valid = None, None, False
        bm_exp = cls.BRAND_EXPLICIT_RE.search(search_corpus)
        if bm_exp:
            brand_raw = bm_exp.group(0).strip()
            brand_norm = bm_exp.group(1).strip()
            brand_valid = len(brand_norm) >= 2
        else:
            for kb in cls.KNOWN_PACKAGING_BRANDS:
                if re.search(rf"\b{re.escape(kb)}\b", clean, re.IGNORECASE):
                    brand_raw = kb
                    brand_norm = kb
                    brand_valid = True
                    break

        prod_raw, prod_norm, prod_valid = None, None, False
        pm_exp = cls.PRODUCT_NAME_EXPLICIT_RE.search(search_corpus)
        if pm_exp:
            prod_raw = pm_exp.group(0).strip()
            prod_norm = pm_exp.group(1).strip().rstrip(".,;:")
            prod_valid = len(prod_norm) >= 3
        elif sku_or_model:
            prod_raw = sku_m.group(0).strip() if sku_m else sku_or_model
            prod_norm = sku_or_model
            prod_valid = True

        coo_raw, coo_norm, coo_valid = None, None, False
        cm_exp = cls.COUNTRY_OF_ORIGIN_RE.search(search_corpus)
        if cm_exp:
            coo_raw = cm_exp.group(0).strip()
            coo_val = next((g for g in cm_exp.groups() if g), "").strip().rstrip(".,;:|")
            if coo_val:
                coo_norm = coo_val.title()
                coo_valid = len(coo_norm) >= 3

        fields = {
            "brand_name": build_field("brand_name", brand_raw, brand_norm, brand_valid),
            "product_name": build_field("product_name", prod_raw, prod_norm, prod_valid),
            "mrp": build_field(
                "mrp",
                mrp_raw,
                mrp_norm,
                mrp_valid,
                currency=mrp_curr,
                override_status=mrp_override_status,
                candidate_values=list(mrp_candidates.keys()) if mrp_candidates else None,
            ),
            "inclusive_of_taxes": build_field("inclusive_of_taxes", tax_raw, tax_norm, tax_valid),
            "batch_number": build_field("batch_number", batch_raw, batch_norm, batch_valid),
            "net_quantity": build_field("net_quantity", qty_raw, qty_norm, qty_valid),
            "manufacturer": build_field("manufacturer", mfg_raw, mfg_norm, mfg_valid),
            "packer": build_field("packer", pk_raw, pk_norm, pk_valid),
            "importer": build_field("importer", imp_raw, imp_norm, imp_valid),
            "country_of_origin": build_field("country_of_origin", coo_raw, coo_norm, coo_valid),
            "mfg_or_pkd_date": build_field(
                "mfg_or_pkd_date",
                dt_raw,
                dt_norm,
                dt_valid,
                override_status=dt_override,
                candidate_values=dt_candidates,
                validation_notes=dt_notes or None,
            ),
            "expiry_or_best_before": build_field(
                "expiry_or_best_before",
                exp_raw,
                exp_norm,
                exp_valid,
                override_status=exp_override,
                candidate_values=exp_candidates,
                validation_notes=exp_notes or None,
            ),
            "licence_registrations": build_field(
                "licence_registrations",
                lic_raw,
                lic_norm,
                lic_valid,
                override_status=lic_override,
                candidate_values=lic_all_candidates or None,
                validation_notes=lic_notes or None,
            ),
        }

        extracted_count = sum(
            1 for f in fields.values() if f.normalized_value is not None
        )
        applicable_missing = [
            k for k, f in fields.items()
            if k not in ("inclusive_of_taxes", "expiry_or_best_before", "brand_name", "product_name", "country_of_origin") and f.applicable_for_category and f.normalized_value is None
        ]

        if not clean or len(clean) <= 3:
            extraction_status = "NO_PACKAGING_TEXT_DETECTED"
        elif extracted_count >= 2 or (extracted_count >= 1 and len(clean.split()) >= 6):
            extraction_status = "TEXT_EXTRACTED_SUCCESSFULLY"
        else:
            extraction_status = "INSUFFICIENT_PACKAGING_TEXT"

        return {
            "contract_version": "4.4.0-ocr-v1",
            "extraction_status": extraction_status,
            "statutory_fields_extracted_count": extracted_count,
            "applicable_fields_missing": applicable_missing,
            "raw_ocr_text": clean if clean else None,
            "fields": {k: v.to_dict() for k, v in fields.items()},
            "sku_or_model": sku_or_model,
            "confidence_calibrated": False,
            "confidence_calibration_status": "UNCALIBRATED_HEURISTIC_CTC_SCORE",
            "calibration_metadata": {
                "calibrated": False,
                "status": "UNCALIBRATED_FEASIBILITY_INSUFFICIENT",
                "calibrator_type": None,
                "note": "Raw CTC recognition scores are uncalibrated pending out-of-fold multi-stratum ECE <= 0.10 verification.",
            },
            "zero_penalty_applied": True,
            "legal_disclaimer": (
                "OCR field extraction reflects text recognized from packaging imagery only. "
                "Extracted text does NOT independently prove statutory compliance, legal violation, or counterfeit status."
            ),
        }
