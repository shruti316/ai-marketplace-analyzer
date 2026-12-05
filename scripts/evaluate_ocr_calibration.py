"""
Independent Field-Level OCR Confidence Calibration Study (Milestone 4.4 — Workstream A).

Protocol:
1. Fit Split (Original Dev, GroupKFold by barcode/product group to prevent leakage)
2. Validation Split (Remediation Dev, independent model selection between Platt & Isotonic)
3. Locked Final Evaluation (Original Blind Held-Out, read-only, zero fitting)

Evaluates Raw CTC Score vs. Platt Scaling vs. Isotonic Regression across:
- Brier Score & 95% Bootstrap CI
- 10-bin Expected Calibration Error (ECE) & 95% Bootstrap CI
- Reliability Diagram bin breakdown
- Stratified breakdown by field type (mrp, batch_number, mfg_or_pkd_date, other) and script (en, hi/mixed)

Enforces strict promotion gates: keeps `confidence_calibrated: False` unless minimum sample count
(>= 200 annotated field instances), Brier improvement, and ECE <= 0.10 all hold.
"""

import json
import re
import sys
from pathlib import Path
from typing import Any, Dict, List

import numpy as np

PROJECT_ROOT = Path(__file__).resolve().parents[1]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from scripts.benchmark_packaging_ocr import fields_match
from src.ocr.confidence_calibrator import (
    CalibrationPromotionDecision,
    IsotonicCalibrator,
    MAX_ECE_FOR_PROMOTION,
    MIN_CALIBRATION_FIELDS_FOR_PROMOTION,
    PlattCalibrator,
    brier_score,
    bootstrap_metric_ci95,
    expected_calibration_error,
    group_kfold_indices,
)
from src.ocr.packaging_classifier import PackagingImageClassifier
from src.ocr.rapid_ocr_engine import DualScriptRapidOCREngine
from src.ocr.statutory_label_extractor import StatutoryLabelExtractor


def _product_group_key(sample: Dict[str, Any]) -> str:
    img = str(sample.get("image_path", ""))
    base = Path(img).stem
    m = re.match(r"^(\d{8,14})", base)
    if m:
        return m.group(1)
    return re.sub(r"_(?:rot90|optical|blur|lowres|glare|clear|ing|pkg).*$", "", sample["id"])


def extract_field_records(
    dataset_path: Path,
    ocr_engine: DualScriptRapidOCREngine,
    classifier: PackagingImageClassifier,
) -> List[Dict[str, Any]]:
    raw = json.loads(dataset_path.read_text(encoding="utf-8"))
    samples = raw if isinstance(raw, list) else raw["samples"]
    records: List[Dict[str, Any]] = []

    for item in samples:
        if not item.get("is_packaging_image"):
            continue
        expected = item.get("expected_fields") or {}
        if not expected:
            continue
        img_bytes = (PROJECT_ROOT / item["image_path"]).read_bytes()
        clf = classifier.classify_bytes(img_bytes, image_source="CALIBRATION_EVAL")
        ocr_res = ocr_engine.recognize_bytes(
            img_bytes=img_bytes,
            engine_preference="rapidocr",
            language_mode="auto",
            preprocess=True,
            try_rotations=True,
        )
        stat = StatutoryLabelExtractor.extract(
            raw_text=ocr_res["raw_text"],
            lines=ocr_res["lines"],
            source_image_sha256=clf.provenance.sha256 or "",
            ocr_engine=ocr_res["provenance"]["ocr_engine"],
            ocr_model_version=ocr_res["provenance"]["ocr_model_version"],
            overall_ocr_confidence=ocr_res["mean_confidence"],
            category=item["category"],
        )
        ex_fields = stat["fields"]
        grp = _product_group_key(item)

        for fname, truth_val in expected.items():
            truth_norm = "true" if fname == "inclusive_of_taxes" and truth_val is True else str(truth_val)
            fobj = ex_fields.get(fname, {})
            pred_val = fobj.get("normalized_value")
            matched = fields_match(fname, pred_val, truth_norm)
            raw_conf = float(fobj.get("confidence", 0.0)) if pred_val is not None else float(ocr_res["mean_confidence"] * 0.25)
            records.append({
                "id": item["id"],
                "group": grp,
                "field": fname,
                "language": item.get("language", "en"),
                "has_pred": 1 if pred_val is not None else 0,
                "raw_conf": round(raw_conf, 4),
                "y": 1 if matched else 0,
            })
    return records


def summarize_predictions(y: np.ndarray, p: np.ndarray, recs: List[Dict[str, Any]]) -> Dict[str, Any]:
    bs = brier_score(y, p)
    ece, bins = expected_calibration_error(y, p, n_bins=10)
    bs_ci = bootstrap_metric_ci95(y, p, brier_score, n_boot=500, seed=42)
    ece_ci = bootstrap_metric_ci95(y, p, lambda a, b: expected_calibration_error(a, b)[0], n_boot=500, seed=42)

    by_field: Dict[str, Any] = {}
    for fk in ["mrp", "batch_number", "mfg_or_pkd_date", "net_quantity", "licence_registrations"]:
        idx = [i for i, r in enumerate(recs) if r["field"] == fk]
        if idx:
            yi, pi = y[idx], p[idx]
            by_field[fk] = {
                "count": len(idx),
                "accuracy": round(float(np.mean(yi)), 4),
                "brier": round(brier_score(yi, pi), 4),
                "ece": round(expected_calibration_error(yi, pi, n_bins=5)[0], 4),
            }

    by_script: Dict[str, Any] = {}
    for label, langs in [("en", {"en"}), ("hi_mixed", {"hi", "mixed"})]:
        idx = [i for i, r in enumerate(recs) if r["language"] in langs]
        if idx:
            yi, pi = y[idx], p[idx]
            by_script[label] = {
                "count": len(idx),
                "accuracy": round(float(np.mean(yi)), 4),
                "brier": round(brier_score(yi, pi), 4),
                "ece": round(expected_calibration_error(yi, pi, n_bins=5)[0], 4),
            }

    return {
        "count": int(y.size),
        "empirical_accuracy": round(float(np.mean(y)), 4) if y.size else 0.0,
        "brier_score": round(bs, 4),
        "brier_ci95": bs_ci,
        "ece_10bin": round(ece, 4),
        "ece_ci95": ece_ci,
        "reliability_bins": bins,
        "by_field": by_field,
        "by_script": by_script,
    }


def main():
    engine = DualScriptRapidOCREngine.get_instance()
    shared_det = getattr(engine._en_ocr, "text_det", None) if engine._en_ocr else None
    clf = PackagingImageClassifier(text_detector=shared_det, rapid_ocr_instance=engine._en_ocr)

    fit_recs = extract_field_records(PROJECT_ROOT / "data/ocr_packaging_ground_truth.json", engine, clf)
    val_recs = extract_field_records(PROJECT_ROOT / "data/ocr_remediation_dev_ground_truth.json", engine, clf)
    held_recs = extract_field_records(PROJECT_ROOT / "data/ocr_packaging_heldout_ground_truth.json", engine, clf)

    fit_c = np.array([r["raw_conf"] for r in fit_recs], dtype=float)
    fit_h = np.array([r["has_pred"] for r in fit_recs], dtype=int)
    fit_y = np.array([r["y"] for r in fit_recs], dtype=int)
    fit_g = [r["group"] for r in fit_recs]

    # Out-of-fold predictions on Fit set grouped by product/barcode (zero SKU leakage)
    oof_platt = np.zeros_like(fit_c)
    oof_iso = np.zeros_like(fit_c)
    for tr_idx, va_idx in group_kfold_indices(fit_g, n_splits=5):
        pc = PlattCalibrator().fit(fit_c[tr_idx], fit_y[tr_idx], fit_h[tr_idx])
        ic = IsotonicCalibrator().fit(fit_c[tr_idx], fit_y[tr_idx])
        oof_platt[va_idx] = pc.predict_proba(fit_c[va_idx], fit_h[va_idx])
        oof_iso[va_idx] = ic.predict_proba(fit_c[va_idx])

    # Fit final feasibility calibrators on Fit set only -> evaluate on Validation & Blind Held-Out
    full_platt = PlattCalibrator().fit(fit_c, fit_y, fit_h)
    full_iso = IsotonicCalibrator().fit(fit_c, fit_y)

    val_c = np.array([r["raw_conf"] for r in val_recs], dtype=float)
    val_h = np.array([r["has_pred"] for r in val_recs], dtype=int)
    val_y = np.array([r["y"] for r in val_recs], dtype=int)
    val_platt = full_platt.predict_proba(val_c, val_h)
    val_iso = full_iso.predict_proba(val_c)

    held_c = np.array([r["raw_conf"] for r in held_recs], dtype=float)
    held_h = np.array([r["has_pred"] for r in held_recs], dtype=int)
    held_y = np.array([r["y"] for r in held_recs], dtype=int)
    held_platt = full_platt.predict_proba(held_c, held_h)
    held_iso = full_iso.predict_proba(held_c)

    oof_raw_ece = expected_calibration_error(fit_y, fit_c)[0]
    oof_platt_ece = expected_calibration_error(fit_y, oof_platt)[0]
    oof_iso_ece = expected_calibration_error(fit_y, oof_iso)[0]
    val_raw_brier = brier_score(val_y, val_c)
    val_platt_brier = brier_score(val_y, val_platt)
    val_iso_brier = brier_score(val_y, val_iso)
    best_model = "PLATT" if val_platt_brier <= val_iso_brier else "ISOTONIC"
    best_val_ece = expected_calibration_error(val_y, val_platt if best_model == "PLATT" else val_iso)[0]

    gate_failures: List[str] = []
    total_dev_fields = len(fit_recs) + len(val_recs)
    if total_dev_fields < MIN_CALIBRATION_FIELDS_FOR_PROMOTION:
        gate_failures.append(f"INSUFFICIENT_SAMPLE_SIZE:{total_dev_fields}_lt_{MIN_CALIBRATION_FIELDS_FOR_PROMOTION}")
    if best_val_ece > MAX_ECE_FOR_PROMOTION:
        gate_failures.append(f"VALIDATION_ECE_ABOVE_CAP:{round(best_val_ece, 4)}_gt_{MAX_ECE_FOR_PROMOTION}")
    if min(val_platt_brier, val_iso_brier) >= val_raw_brier:
        gate_failures.append("NO_VALIDATION_BRIER_IMPROVEMENT")
    hi_mixed_val = sum(1 for r in (fit_recs + val_recs) if r["language"] in ("hi", "mixed"))
    if hi_mixed_val < 20:
        gate_failures.append(f"INSUFFICIENT_HINDI_MIXED_FIELDS:{hi_mixed_val}_lt_20")

    decision = CalibrationPromotionDecision(
        confidence_calibrated=(len(gate_failures) == 0),
        status="CALIBRATED" if len(gate_failures) == 0 else "UNCALIBRATED_FEASIBILITY_INSUFFICIENT",
        selected_calibrator=best_model,
        fit_field_count=len(fit_recs),
        validation_field_count=len(val_recs),
        oof_raw_ece=round(oof_raw_ece, 4),
        oof_platt_ece=round(oof_platt_ece, 4),
        oof_isotonic_ece=round(oof_iso_ece, 4),
        gate_failures=gate_failures,
    )

    out = {
        "protocol": "GroupKFold_OOF_Fit_Validation_LockedHeldOut",
        "promotion_decision": decision.to_dict(),
        "fit_oof": {
            "raw_ctc": summarize_predictions(fit_y, fit_c, fit_recs),
            "platt_oof": summarize_predictions(fit_y, oof_platt, fit_recs),
            "isotonic_oof": summarize_predictions(fit_y, oof_iso, fit_recs),
        },
        "validation_split": {
            "raw_ctc": summarize_predictions(val_y, val_c, val_recs),
            "platt": summarize_predictions(val_y, val_platt, val_recs),
            "isotonic": summarize_predictions(val_y, val_iso, val_recs),
        },
        "heldout_final_eval": {
            "raw_ctc": summarize_predictions(held_y, held_c, held_recs),
            "platt": summarize_predictions(held_y, held_platt, held_recs),
            "isotonic": summarize_predictions(held_y, held_iso, held_recs),
        },
    }
    out_path = PROJECT_ROOT / "data/ocr_calibration_feasibility_results.json"
    out_path.write_text(json.dumps(out, indent=2), encoding="utf-8")
    print(f"Saved calibration study to {out_path}")
    print("Promotion decision:", json.dumps(decision.to_dict(), indent=2))
    print("Heldout Brier Raw/Platt/Iso:", out["heldout_final_eval"]["raw_ctc"]["brier_score"], out["heldout_final_eval"]["platt"]["brier_score"], out["heldout_final_eval"]["isotonic"]["brier_score"])
    print("Heldout ECE Raw/Platt/Iso:", out["heldout_final_eval"]["raw_ctc"]["ece_10bin"], out["heldout_final_eval"]["platt"]["ece_10bin"], out["heldout_final_eval"]["isotonic"]["ece_10bin"])


if __name__ == "__main__":
    main()
