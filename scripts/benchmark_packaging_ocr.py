"""
Packaging OCR & Statutory Label Extraction Real-Image Benchmark (Milestone 4.3 — Workstream D).

Evaluates:
- RapidOCR ONNX Runtime CPU (en_PP-OCRv5 + devanagari_PP-OCRv3)
- Windows Native WinRT OCR (winocr-winrt) side-by-side on identical images

Metrics computed on genuine Indian packaging photographs:
- Packaging Image Classifier Precision / Recall (separating ordinary photos from packaging)
- Character Error Rate (CER) & Word Error Rate (WER), overall and per condition/script
- Statutory Field Extraction Precision, Recall, F1 & Exact Match (MRP, Batch, Net Qty, Mfg Date, Mfg Entity, Licences)
- Latency (mean, p50, p95 ms) & Peak Process RSS Memory (MB)
- Empirical confidence vs accuracy alignment check (explicitly checking calibration vs heuristic)
"""

import argparse
import json
import math
import os
import re
import sys
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
import psutil

PROJECT_ROOT = Path(__file__).resolve().parents[1]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from src.ocr.packaging_classifier import PackagingImageClassifier
from src.ocr.rapid_ocr_engine import DualScriptRapidOCREngine
from src.ocr.statutory_label_extractor import StatutoryLabelExtractor


def levenshtein_distance(seq1: List[str] | str, seq2: List[str] | str) -> int:
    n, m = len(seq1), len(seq2)
    if n == 0:
        return m
    if m == 0:
        return n
    prev = list(range(m + 1))
    for i in range(1, n + 1):
        curr = [i] + [0] * m
        c1 = seq1[i - 1]
        for j in range(1, m + 1):
            cost = 0 if c1 == seq2[j - 1] else 1
            curr[j] = min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost)
        prev = curr
    return prev[m]


def compute_cer_wer(hyp: str, ref: str) -> Tuple[float, float]:
    h_norm = re.sub(r"\s+", " ", (hyp or "").strip())
    r_norm = re.sub(r"\s+", " ", (ref or "").strip())
    if not r_norm:
        return (0.0 if not h_norm else 1.0), (0.0 if not h_norm else 1.0)
    cer = levenshtein_distance(h_norm, r_norm) / float(len(r_norm))
    h_words = h_norm.split()
    r_words = r_norm.split()
    wer = levenshtein_distance(h_words, r_words) / float(max(1, len(r_words)))
    return min(1.5, cer), min(1.5, wer)


def normalize_field_for_match(field_name: str, val: Optional[str]) -> str:
    if not val:
        return ""
    s = str(val).strip().lower()
    if field_name == "mrp":
        # Extract numeric amount e.g. '₹40.00' / '40.0' / '05.00' -> float formatted
        nums = re.findall(r"\d+(?:\.\d+)?", s.replace(",", ""))
        if nums:
            return f"{float(nums[0]):.2f}"
    if field_name == "inclusive_of_taxes":
        if "inclusive" in s or "true" in s:
            return "true"
    if field_name == "net_quantity":
        return re.sub(r"\s+", "", s)
    if field_name == "mfg_or_pkd_date":
        return re.sub(r"[-.]", "/", re.sub(r"\s+", "", s))
    if field_name == "batch_number":
        return re.sub(r"[\s.]", "", s)
    if field_name == "licence_registrations":
        nums = re.findall(r"\d{14}|[a-z]+/[a-z]+-\d+/\d+|r-\d+", s)
        return "|".join(nums) if nums else s
    if field_name == "manufacturer":
        return re.sub(r"[^a-z0-9]", "", s)[:18]
    return re.sub(r"\s+", "", s)


def fields_match(field_name: str, pred: Optional[str], truth: Optional[str]) -> bool:
    pn = normalize_field_for_match(field_name, pred)
    tn = normalize_field_for_match(field_name, truth)
    if not pn or not tn:
        return False
    if pn == tn:
        return True
    if field_name in ("manufacturer", "licence_registrations") and (tn in pn or pn in tn):
        return True
    return False


def wilson_ci95(successes: int, total: int, z: float = 1.959964) -> List[float]:
    """95% Wilson score interval for binomial proportions."""
    if total <= 0:
        return [0.0, 0.0]
    p = successes / total
    z2 = z * z
    denom = 1.0 + z2 / total
    center = (p + z2 / (2.0 * total)) / denom
    margin = (z * math.sqrt((p * (1.0 - p) + z2 / (4.0 * total)) / total)) / denom
    return [round(max(0.0, center - margin), 4), round(min(1.0, center + margin), 4)]


def bootstrap_mean_ci95(values: List[float], n_boot: int = 1000, seed: int = 42, decimals: int = 4) -> List[float]:
    """Non-parametric percentile bootstrap 95% CI for sample mean."""
    if not values:
        return [0.0, 0.0]
    arr = np.asarray(values, dtype=float)
    if len(arr) == 1:
        v = round(float(arr[0]), decimals)
        return [v, v]
    rng = np.random.default_rng(seed)
    idx = rng.integers(0, len(arr), size=(n_boot, len(arr)))
    means = arr[idx].mean(axis=1)
    lo, hi = np.percentile(means, [2.5, 97.5])
    return [round(float(lo), decimals), round(float(hi), decimals)]


def evaluate_engine(
    engine_pref: str,
    samples: List[Dict[str, Any]],
    ocr_engine: DualScriptRapidOCREngine,
    classifier: PackagingImageClassifier,
) -> Dict[str, Any]:
    proc = psutil.Process(os.getpid())
    rss_start_mb = proc.memory_info().rss / (1024 * 1024)
    peak_rss_mb = rss_start_mb

    latencies: List[float] = []
    cer_list: List[float] = []
    wer_list: List[float] = []
    by_tag: Dict[str, Dict[str, List[float]]] = {}
    by_lang: Dict[str, Dict[str, List[float]]] = {}

    clf_tp, clf_fp, clf_tn, clf_fn = 0, 0, 0, 0
    tp_fields, fp_fields, fn_fields = 0, 0, 0
    mrp_exact, mrp_total = 0, 0
    batch_exact, batch_total = 0, 0
    conf_pairs: List[Tuple[float, float]] = []  # (ocr_confidence, 1 - cer)
    per_sample_records: List[Dict[str, Any]] = []

    for item in samples:
        img_path = PROJECT_ROOT / item["image_path"]
        img_bytes = img_path.read_bytes()

        clf = classifier.classify_bytes(img_bytes, image_source="BENCHMARK_DATASET")
        peak_rss_mb = max(peak_rss_mb, proc.memory_info().rss / (1024 * 1024))

        is_pkg_truth = bool(item["is_packaging_image"])
        pred_pkg_or_uncertain = clf.should_run_statutory_ocr

        if is_pkg_truth:
            if pred_pkg_or_uncertain:
                clf_tp += 1
            else:
                clf_fn += 1
        else:
            if pred_pkg_or_uncertain:
                clf_fp += 1
            else:
                clf_tn += 1

        if not is_pkg_truth:
            per_sample_records.append({
                "id": item["id"],
                "type": "negative_control",
                "classification_status": clf.classification_status,
                "ocr_skipped": not clf.should_run_statutory_ocr,
            })
            continue

        ocr_res = ocr_engine.recognize_bytes(
            img_bytes=img_bytes,
            engine_preference=engine_pref,
            language_mode="auto",
            preprocess=True,
            try_rotations=True,
        )
        peak_rss_mb = max(peak_rss_mb, proc.memory_info().rss / (1024 * 1024))

        lat = float(ocr_res["provenance"]["execution_time_ms"])
        latencies.append(lat)

        gt_text = item["ground_truth_text"]
        hyp_text = ocr_res["raw_text"]
        cer, wer = compute_cer_wer(hyp_text, gt_text)
        cer_list.append(cer)
        wer_list.append(wer)
        conf_pairs.append((float(ocr_res["mean_confidence"]), max(0.0, 1.0 - min(1.0, cer))))

        lang = item["language"]
        by_lang.setdefault(lang, {"cer": [], "wer": []})
        by_lang[lang]["cer"].append(cer)
        by_lang[lang]["wer"].append(wer)

        for tag in item["condition_tags"]:
            by_tag.setdefault(tag, {"cer": [], "wer": []})
            by_tag[tag]["cer"].append(cer)
            by_tag[tag]["wer"].append(wer)

        stat = StatutoryLabelExtractor.extract(
            raw_text=hyp_text,
            lines=ocr_res["lines"],
            source_image_sha256=clf.provenance.sha256 or "",
            ocr_engine=ocr_res["provenance"]["ocr_engine"],
            ocr_model_version=ocr_res["provenance"]["ocr_model_version"],
            overall_ocr_confidence=ocr_res["mean_confidence"],
            category=item["category"],
        )

        expected = item.get("expected_fields", {})
        extracted_fields = stat["fields"]
        sample_field_eval = {}

        for fname, truth_val in expected.items():
            truth_norm_val = "true" if fname == "inclusive_of_taxes" and truth_val is True else str(truth_val)
            pred_val = extracted_fields.get(fname, {}).get("normalized_value")
            matched = fields_match(fname, pred_val, truth_norm_val)
            sample_field_eval[fname] = {
                "truth": truth_val,
                "pred": pred_val,
                "status": extracted_fields.get(fname, {}).get("validation_status"),
                "candidates": extracted_fields.get(fname, {}).get("candidate_values"),
                "match": matched,
            }
            if matched:
                tp_fields += 1
            else:
                fn_fields += 1
                if pred_val is not None:
                    fp_fields += 1

            if fname == "mrp":
                mrp_total += 1
                if matched:
                    mrp_exact += 1
            if fname == "batch_number":
                batch_total += 1
                if matched:
                    batch_exact += 1

        # Count unexpected false positives when expected_fields was explicitly annotated on full-label cases
        if expected:
            for fname in ["mrp", "batch_number", "net_quantity", "mfg_or_pkd_date"]:
                if fname not in expected and extracted_fields.get(fname, {}).get("normalized_value") is not None:
                    # Only count if that field isn't actually present in GT text
                    pred_v = str(extracted_fields[fname]["normalized_value"]).lower()
                    if pred_v.replace("₹", "") not in gt_text.lower():
                        fp_fields += 1

        per_sample_records.append({
            "id": item["id"],
            "image": item["image_path"],
            "is_optical_transform": item["is_optical_transform"],
            "language": lang,
            "tags": item["condition_tags"],
            "classification_status": clf.classification_status,
            "rot_deg": ocr_res["provenance"]["orientation_recovered_deg"],
            "latency_ms": round(lat, 1),
            "stage_timings_ms": ocr_res["provenance"].get("stage_timings_ms"),
            "cer": round(cer, 4),
            "wer": round(wer, 4),
            "mean_conf": ocr_res["mean_confidence"],
            "detected_scripts": ocr_res["detected_scripts"],
            "fields": sample_field_eval,
        })

    prec = tp_fields / max(1, tp_fields + fp_fields)
    rec = tp_fields / max(1, tp_fields + fn_fields)
    f1 = (2 * prec * rec / max(1e-9, prec + rec)) if (prec + rec) > 0 else 0.0

    clf_prec = clf_tp / max(1, clf_tp + clf_fp)
    clf_rec = clf_tp / max(1, clf_tp + clf_fn)
    clf_f1 = (2 * clf_prec * clf_rec / max(1e-9, clf_prec + clf_rec)) if (clf_prec + clf_rec) > 0 else 0.0

    stage_keys = [
        "decode_ms",
        "preprocess_ms",
        "det_ms",
        "cls_ms",
        "en_rec_ms",
        "hi_rec_ms",
        "orientation_recovery_ms",
    ]
    stage_means_ms: Dict[str, float] = {}
    for sk in stage_keys:
        vals = [
            float(r["stage_timings_ms"][sk])
            for r in per_sample_records
            if isinstance(r.get("stage_timings_ms"), dict) and sk in r["stage_timings_ms"]
        ]
        if vals:
            stage_means_ms[sk] = round(float(np.mean(vals)), 1)

    corr = 0.0
    if len(conf_pairs) >= 3:
        xs = np.array([c[0] for c in conf_pairs])
        ys = np.array([c[1] for c in conf_pairs])
        if np.std(xs) > 1e-6 and np.std(ys) > 1e-6:
            corr = float(np.corrcoef(xs, ys)[0, 1])

    return {
        "engine": engine_pref,
        "rss_start_mb": round(rss_start_mb, 2),
        "peak_rss_mb": round(peak_rss_mb, 2),
        "classifier": {
            "tp": clf_tp,
            "fp": clf_fp,
            "tn": clf_tn,
            "fn": clf_fn,
            "confusion_matrix": {"tp": clf_tp, "fp": clf_fp, "tn": clf_tn, "fn": clf_fn},
            "precision": round(clf_prec, 4),
            "precision_ci95": wilson_ci95(clf_tp, clf_tp + clf_fp),
            "recall": round(clf_rec, 4),
            "recall_ci95": wilson_ci95(clf_tp, clf_tp + clf_fn),
            "f1": round(clf_f1, 4),
            "accuracy": round((clf_tp + clf_tn) / max(1, len(samples)), 4),
            "accuracy_ci95": wilson_ci95(clf_tp + clf_tn, len(samples)),
        },
        "text_metrics": {
            "samples_evaluated": len(cer_list),
            "mean_cer": round(float(np.mean(cer_list)), 4) if cer_list else 0.0,
            "mean_cer_ci95": bootstrap_mean_ci95(cer_list, decimals=4),
            "median_cer": round(float(np.median(cer_list)), 4) if cer_list else 0.0,
            "mean_wer": round(float(np.mean(wer_list)), 4) if wer_list else 0.0,
            "mean_wer_ci95": bootstrap_mean_ci95(wer_list, decimals=4),
            "median_wer": round(float(np.median(wer_list)), 4) if wer_list else 0.0,
            "by_language": {
                k: {
                    "count": len(v["cer"]),
                    "mean_cer": round(float(np.mean(v["cer"])), 4),
                    "mean_wer": round(float(np.mean(v["wer"])), 4),
                }
                for k, v in by_lang.items()
            },
            "by_condition": {
                k: {
                    "count": len(v["cer"]),
                    "mean_cer": round(float(np.mean(v["cer"])), 4),
                    "mean_wer": round(float(np.mean(v["wer"])), 4),
                }
                for k, v in sorted(by_tag.items())
            },
        },
        "field_metrics": {
            "tp": tp_fields,
            "fp": fp_fields,
            "fn": fn_fields,
            "precision": round(prec, 4),
            "precision_ci95": wilson_ci95(tp_fields, tp_fields + fp_fields),
            "recall": round(rec, 4),
            "recall_ci95": wilson_ci95(tp_fields, tp_fields + fn_fields),
            "f1": round(f1, 4),
            "mrp_exact_match": f"{mrp_exact}/{mrp_total}",
            "mrp_accuracy": round(mrp_exact / max(1, mrp_total), 4),
            "mrp_accuracy_ci95": wilson_ci95(mrp_exact, mrp_total),
            "batch_exact_match": f"{batch_exact}/{batch_total}",
            "batch_accuracy": round(batch_exact / max(1, batch_total), 4),
            "batch_accuracy_ci95": wilson_ci95(batch_exact, batch_total),
        },
        "performance": {
            "mean_latency_ms": round(float(np.mean(latencies)), 1) if latencies else 0.0,
            "mean_latency_ci95_ms": bootstrap_mean_ci95(latencies, decimals=1),
            "p50_latency_ms": round(float(np.percentile(latencies, 50)), 1) if latencies else 0.0,
            "p95_latency_ms": round(float(np.percentile(latencies, 95)), 1) if latencies else 0.0,
            "stage_timings_mean_ms": stage_means_ms,
            "confidence_accuracy_pearson_r": round(corr, 4),
            "confidence_calibrated": False,
            "calibration_note": "Uncalibrated heuristic / CTC score; confidence calibration NOT claimed without held-out calibration curve.",
        },
        "per_sample": per_sample_records,
    }


def main():
    parser = argparse.ArgumentParser(description="Packaging OCR Benchmark Runner")
    parser.add_argument("--dataset", default="data/ocr_packaging_ground_truth.json", help="Ground truth JSON path")
    parser.add_argument("--out", default="data/ocr_benchmark_results.json", help="Output results JSON path")
    parser.add_argument("--skip-winrt", action="store_true", help="Skip WinRT side-by-side run")
    args = parser.parse_args()

    gt_path = PROJECT_ROOT / args.dataset
    samples = json.loads(gt_path.read_text(encoding="utf-8"))
    print(f"Loaded {len(samples)} labelled benchmark images ({sum(1 for s in samples if s['is_packaging_image'])} packaging, {sum(1 for s in samples if not s['is_packaging_image'])} negative controls) from {args.dataset}", flush=True)

    t_init0 = time.perf_counter()
    engine = DualScriptRapidOCREngine.get_instance()
    shared_det = getattr(engine._en_ocr, "text_det", None) if engine._en_ocr else None
    classifier = PackagingImageClassifier(text_detector=shared_det, rapid_ocr_instance=engine._en_ocr)
    init_ms = round((time.perf_counter() - t_init0) * 1000.0, 1)

    # Warm up ORT CPU graphs on first packaging sample so image #1 isn't conflated with ORT cold JIT
    first_pkg = next((s for s in samples if s["is_packaging_image"]), None)
    warmup_ms = 0.0
    if first_pkg:
        t_w0 = time.perf_counter()
        _ = engine.recognize_bytes((PROJECT_ROOT / first_pkg["image_path"]).read_bytes(), engine_preference="rapidocr", language_mode="auto")
        warmup_ms = round((time.perf_counter() - t_w0) * 1000.0, 1)

    rapid_report = evaluate_engine("rapidocr", samples, engine, classifier)
    rapid_report["performance"]["model_init_ms"] = init_ms
    rapid_report["performance"]["warmup_ms"] = warmup_ms

    engines_dict: Dict[str, Any] = {"rapidocr_onnx_cpu": rapid_report}
    if not args.skip_winrt:
        engines_dict["winrt_winocr"] = evaluate_engine("winrt", samples, engine, classifier)

    full_report = {
        "benchmark_timestamp": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "dataset_file": args.dataset,
        "total_images": len(samples),
        "engines": engines_dict,
    }

    out_path = PROJECT_ROOT / args.out
    out_path.write_text(json.dumps(full_report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"\nSaved full benchmark results to {out_path} (init={init_ms}ms, warmup={warmup_ms}ms)", flush=True)

    for key, rep in full_report["engines"].items():
        print(f"\n================ {key.upper()} ================")
        print("Classifier:", rep["classifier"])
        print("Text Metrics:", json.dumps(rep["text_metrics"], indent=2))
        print("Field Metrics:", json.dumps(rep["field_metrics"], indent=2))
        print("Performance:", json.dumps(rep["performance"], indent=2))
        print("Peak RSS MB:", rep["peak_rss_mb"])


if __name__ == "__main__":
    main()
