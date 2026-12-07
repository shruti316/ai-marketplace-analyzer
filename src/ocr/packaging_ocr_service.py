"""
Unified Packaging OCR Pipeline Service & CLI Bridge (Milestone 4.3 — Workstreams A, B, C).

Pipeline per candidate image:
1. Packaging Image Identification (PACKAGING_IMAGE_FOUND | NO_PACKAGING_IMAGE | PACKAGING_IMAGE_UNCERTAIN | IMAGE_DOWNLOAD_FAILED)
2. Targeted OCR Execution ONLY on identified packaging/uncertain/user-supplied packaging images
3. Multilingual Statutory Label Extraction (8 Indian Legal Metrology categories with field provenance)
4. Multi-image aggregation preserving per-image provenance & zero-penalty invariants.
"""

import argparse
import base64
import datetime
import json
import os
import sys
import time
from pathlib import Path
from typing import Any, Dict, List, Optional

import psutil

PROJECT_ROOT = Path(__file__).resolve().parents[2]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from src.cv.barcode_reader import detect_barcodes_and_qr
from src.ocr.packaging_classifier import PackagingImageClassifier
from src.ocr.rapid_ocr_engine import DualScriptRapidOCREngine
from src.ocr.statutory_label_extractor import StatutoryLabelExtractor


class PackagingOCRPipelineService:
    """Orchestrates Packaging Classification -> RapidOCR/WinRT -> Statutory Label Extraction."""

    def __init__(self):
        self.ocr_engine = DualScriptRapidOCREngine.get_instance()
        shared_det = getattr(self.ocr_engine._en_ocr, "text_det", None) if self.ocr_engine._en_ocr else None
        self.classifier = PackagingImageClassifier(text_detector=shared_det, rapid_ocr_instance=self.ocr_engine._en_ocr)

    @staticmethod
    def _decode_b64(b64_str: str) -> bytes:
        s = b64_str.strip()
        if "," in s and s.startswith("data:"):
            s = s.split(",", 1)[1]
        return base64.b64decode(s)

    def inspect_candidates(
        self,
        candidates: List[Dict[str, Any]],
        category: Optional[str] = None,
        engine_preference: str = "auto",
        language_mode: str = "auto",
        max_ocr_candidates: int = 3,
    ) -> Dict[str, Any]:
        """
        Inspects 1..N candidate images for a product investigation.
        Deduplicates identical byte SHA-256 hashes before inference and bounds heavy OCR execution
        to `max_ocr_candidates` to protect ₹0 local CPU & memory limits.
        """
        ts = datetime.datetime.now(datetime.timezone.utc).isoformat()
        per_image_results: List[Dict[str, Any]] = []
        seen_shas: Dict[str, int] = {}
        deduplicated_count = 0

        # Pass 1: Decode + Classify all candidates cheaply (with SHA-256 deduplication)
        classified_items: List[Dict[str, Any]] = []
        for idx, cand in enumerate(candidates):
            img_source = str(cand.get("image_source") or "UNKNOWN")
            img_url = cand.get("image_url")
            explicit_pkg = bool(cand.get("explicit_packaging_evidence", False))
            dl_failed = bool(cand.get("download_failed", False))
            dl_reason = cand.get("failure_reason")
            acq_ts = cand.get("acquisition_timestamp") or ts

            img_bytes: Optional[bytes] = None
            if not dl_failed:
                if cand.get("image_path") and os.path.exists(str(cand["image_path"])):
                    try:
                        img_bytes = Path(str(cand["image_path"])).read_bytes()
                    except Exception as e:
                        dl_failed = True
                        dl_reason = f"FILE_READ_ERROR: {e}"
                elif cand.get("image_base64"):
                    try:
                        img_bytes = self._decode_b64(str(cand["image_base64"]))
                    except Exception as e:
                        dl_failed = True
                        dl_reason = f"BASE64_DECODE_ERROR: {e}"
                else:
                    dl_failed = True
                    dl_reason = dl_reason or "NO_IMAGE_PAYLOAD_PROVIDED"

            clf = self.classifier.classify_bytes(
                img_bytes=img_bytes,
                image_source=img_source,
                image_url=img_url,
                acquisition_timestamp=acq_ts,
                download_failed=dl_failed,
                failure_reason=dl_reason,
                explicit_packaging_evidence=explicit_pkg,
            )

            sha = clf.provenance.sha256
            dup_of = seen_shas.get(sha) if sha else None
            if sha and dup_of is None and clf.provenance.download_status == "AVAILABLE":
                seen_shas[sha] = idx
            elif dup_of is not None:
                deduplicated_count += 1

            classified_items.append({
                "idx": idx,
                "clf": clf,
                "img_bytes": img_bytes,
                "explicit_pkg": explicit_pkg,
                "duplicate_of_index": dup_of,
            })

        # Rank eligible packaging candidates so bounded max_ocr_candidates prioritizes top packaging scores & user-supplied packaging
        ranked_eligible = sorted(
            [it for it in classified_items if it["clf"].should_run_statutory_ocr and it["img_bytes"] is not None and it["duplicate_of_index"] is None],
            key=lambda it: (1 if it["explicit_pkg"] else 0, float(it["clf"].packaging_score)),
            reverse=True,
        )[:max(1, max_ocr_candidates)]
        eligible_indices = {item["idx"] for item in ranked_eligible}

        t_pipeline0 = time.perf_counter()
        executed_so_far = 0
        results_by_idx: Dict[int, Dict[str, Any]] = {}

        # Process highest-ranked eligible candidates first under a 24s soft budget so partial results
        # return cleanly before Node's circuit breaker kills the persistent worker.
        ordered_items = ranked_eligible + [it for it in classified_items if it["idx"] not in eligible_indices]
        for item in ordered_items:
            idx = item["idx"]
            clf = item["clf"]
            img_bytes = item["img_bytes"]
            ocr_out: Optional[Dict[str, Any]] = None
            statutory_out: Optional[Dict[str, Any]] = None
            barcode_out: Optional[Dict[str, Any]] = None
            budget_skipped = False

            if idx in eligible_indices and img_bytes is not None:
                if executed_so_far >= 1 and (time.perf_counter() - t_pipeline0) > 24.0:
                    budget_skipped = True
                else:
                    barcode_out = detect_barcodes_and_qr(img_bytes)
                    ocr_out = self.ocr_engine.recognize_bytes(
                        img_bytes=img_bytes,
                        engine_preference=engine_preference,
                        language_mode=language_mode,
                    )
                    executed_so_far += 1
                    prov = ocr_out["provenance"]
                    statutory_out = StatutoryLabelExtractor.extract(
                        raw_text=ocr_out["raw_text"],
                        lines=ocr_out["lines"],
                        source_image_sha256=clf.provenance.sha256 or "",
                        ocr_engine=prov["ocr_engine"],
                        ocr_model_version=prov["ocr_model_version"],
                        overall_ocr_confidence=ocr_out["mean_confidence"],
                        category=category,
                    )
                    for fobj in statutory_out["fields"].values():
                        fobj["source_image_url"] = clf.provenance.image_url
                        fobj["source_candidate_index"] = idx
                        fobj["orientation_recovered_deg"] = prov.get("orientation_recovered_deg", 0)
                        fobj["preprocessing_applied"] = prov.get("preprocessing_applied", [])
            elif clf.should_run_statutory_ocr and item["duplicate_of_index"] is None:
                budget_skipped = True

            results_by_idx[idx] = {
                "candidate_index": idx,
                "classification": clf.to_dict(),
                "duplicate_of_index": item["duplicate_of_index"],
                "ocr_executed": ocr_out is not None,
                "ocr_skipped_due_to_budget": budget_skipped,
                "ocr_result": ocr_out,
                "statutory_extraction": statutory_out,
                "barcode_findings": barcode_out,
            }

        per_image_results = [results_by_idx[i] for i in range(len(classified_items))]

        statuses = [r["classification"]["classification_status"] for r in per_image_results]
        if "PACKAGING_IMAGE_FOUND" in statuses:
            overall_pkg_status = "PACKAGING_IMAGE_FOUND"
        elif "PACKAGING_IMAGE_UNCERTAIN" in statuses:
            overall_pkg_status = "PACKAGING_IMAGE_UNCERTAIN"
        elif statuses and all(s == "IMAGE_DOWNLOAD_FAILED" for s in statuses):
            overall_pkg_status = "IMAGE_DOWNLOAD_FAILED"
        else:
            overall_pkg_status = "NO_PACKAGING_IMAGE"

        ocr_runs = [r for r in per_image_results if r["ocr_executed"] and r["statutory_extraction"]]
        ocr_runs.sort(
            key=lambda r: (
                r["statutory_extraction"]["statutory_fields_extracted_count"],
                r["ocr_result"]["mean_confidence"],
                r["ocr_result"]["word_count"],
            ),
            reverse=True,
        )

        merged_fields: Dict[str, Any] = {}
        sku_or_model: Optional[str] = None
        raw_texts: List[str] = []
        primary_source_img: Optional[Dict[str, Any]] = None
        best_ocr_prov: Optional[Dict[str, Any]] = None
        any_ocr_failed = any(
            r["ocr_executed"] and r["ocr_result"]["provenance"]["inference_status"] in ("OCR_FAILED", "OCR_ENGINE_UNAVAILABLE")
            for r in per_image_results
        )

        if ocr_runs:
            best = ocr_runs[0]
            primary_source_img = best["classification"]["provenance"]
            best_ocr_prov = best["ocr_result"]["provenance"]
            sku_or_model = best["statutory_extraction"].get("sku_or_model")

            merged_fields = dict(best["statutory_extraction"]["fields"])
            for run in ocr_runs:
                if not sku_or_model:
                    sku_or_model = run["statutory_extraction"].get("sku_or_model")
                rt = run["ocr_result"].get("raw_text", "").strip()
                if rt:
                    raw_texts.append(f"[Image #{run['candidate_index']} | {run['classification']['provenance'].get('image_source')}]:\n{rt}")
                for fname, fobj in run["statutory_extraction"]["fields"].items():
                    if merged_fields.get(fname, {}).get("normalized_value") is None and fobj.get("normalized_value") is not None:
                        merged_fields[fname] = fobj

        combined_raw = "\n\n".join(raw_texts) if raw_texts else None
        merged_count = sum(1 for f in merged_fields.values() if f.get("normalized_value") is not None) if merged_fields else 0
        worker_rss_mb = round(psutil.Process(os.getpid()).memory_info().rss / (1024 * 1024), 2)

        barcode_runs = [r.get("barcode_findings") for r in per_image_results if isinstance(r.get("barcode_findings"), dict)]
        detected_barcode_runs = [b for b in barcode_runs if b.get("status") == "DETECTED"]
        primary_barcode_findings = (
            detected_barcode_runs[0]
            if detected_barcode_runs
            else (barcode_runs[0] if barcode_runs else {
                "status": "UNASSESSED",
                "counts": {"total": 0, "barcodes": 0, "qr_codes": 0, "ean13_valid": 0, "ean13_invalid": 0},
                "items": [],
                "image_dimensions": None,
                "real_photo_validation_status": "UNTESTED_ON_USER_REAL_PHOTOS",
                "zero_penalty_applied": True,
            })
        )

        if overall_pkg_status == "IMAGE_DOWNLOAD_FAILED":
            compliance_status = "IMAGE_DOWNLOAD_FAILED"
        elif any_ocr_failed and not combined_raw:
            compliance_status = "OCR_FAILED"
        elif overall_pkg_status == "NO_PACKAGING_IMAGE" and not ocr_runs:
            compliance_status = "NO_PACKAGING_TEXT_DETECTED"
        elif not combined_raw:
            compliance_status = "NO_PACKAGING_TEXT_DETECTED"
        elif merged_count >= 2 or (merged_count >= 1 and len(combined_raw.split()) >= 6):
            compliance_status = "TEXT_EXTRACTED_SUCCESSFULLY"
        else:
            compliance_status = "INSUFFICIENT_PACKAGING_TEXT"

        return {
            "contract_version": "4.4.0-ocr-v1",
            "packaging_identification_status": overall_pkg_status,
            "compliance_status": compliance_status,
            "candidates_inspected_count": len(per_image_results),
            "deduplicated_candidates_count": deduplicated_count,
            "packaging_images_count": sum(1 for s in statuses if s == "PACKAGING_IMAGE_FOUND"),
            "ocr_executed_count": len(ocr_runs),
            "zero_penalty_applied": True,
            "counterfeit_probability": None,
            "primary_packaging_image": primary_source_img,
            "ocr_engine_provenance": best_ocr_prov or (per_image_results[0]["ocr_result"]["provenance"] if ocr_runs else None),
            "raw_ocr_text": combined_raw,
            "statutory_fields_extracted_count": merged_count,
            "sku_or_model": sku_or_model,
            "fields": merged_fields,
            "barcode_findings": primary_barcode_findings,
            "per_image_results": per_image_results,
            "calibration_metadata": {
                "calibrated": False,
                "status": "UNCALIBRATED_FEASIBILITY_INSUFFICIENT",
                "calibrator_type": None,
                "ece_reference": None,
            },
            "worker_rss_mb": worker_rss_mb,
            "legal_disclaimer": (
                "Packaging OCR outputs reflect recognized label text only. Missing fields or OCR failures do NOT impose trust-score penalties "
                "and do NOT independently establish statutory compliance, legal violation, or counterfeit status."
            ),
            "timestamp": ts,
        }


def _json_default(obj: Any) -> Any:
    if hasattr(obj, "item"):
        return obj.item()
    raise TypeError(f"Object of type {type(obj).__name__} is not JSON serializable")


def run_worker_loop():
    import time as _time
    t0 = _time.perf_counter()
    service = PackagingOCRPipelineService()
    init_ms = round((_time.perf_counter() - t0) * 1000, 2)
    print(json.dumps({"worker_ready": True, "init_ms": init_ms}, ensure_ascii=False), flush=True)

    is_first_inference = True
    for raw_line in sys.stdin:
        line = raw_line.strip()
        if not line:
            continue
        req_id = None
        try:
            req = json.loads(line)
            if isinstance(req, dict) and req.get("cmd") == "shutdown":
                print(json.dumps({"id": req.get("id"), "ok": True, "shutdown": True}), flush=True)
                break
            req_id = req.get("id")
            candidates = req.get("candidates") or []
            result = service.inspect_candidates(
                candidates=candidates,
                category=req.get("category"),
                engine_preference=req.get("engine") or "auto",
                language_mode=req.get("lang") or "auto",
                max_ocr_candidates=int(req.get("maxOcrCandidates") or req.get("max_ocr_candidates") or 3),
            )
            prov = result.get("ocr_engine_provenance")
            if isinstance(prov, dict):
                prov["worker_mode"] = "COLD_FIRST_INFERENCE" if is_first_inference else "PERSISTENT_WARM_WORKER"
                prov["worker_cold_init_ms"] = init_ms if is_first_inference else 0.0
            is_first_inference = False
            print(
                json.dumps({"id": req_id, "ok": True, "result": result}, ensure_ascii=False, default=_json_default),
                flush=True,
            )
        except Exception as e:
            print(
                json.dumps({"id": req_id, "ok": False, "error": str(e)}, ensure_ascii=False),
                flush=True,
            )


def main():
    parser = argparse.ArgumentParser(description="TrustSphere Packaging OCR Pipeline CLI")
    parser.add_argument("--images-json", type=str, help="Path to JSON file containing candidate list")
    parser.add_argument("--image", type=str, help="Single image path")
    parser.add_argument("--category", type=str, default=None, help="Product category")
    parser.add_argument("--engine", type=str, default="auto", choices=["auto", "rapidocr", "winrt", "force_fail"])
    parser.add_argument("--lang", type=str, default="auto", choices=["auto", "en", "hi", "mixed"])
    parser.add_argument("--explicit-packaging", action="store_true")
    parser.add_argument("--max-ocr-candidates", type=int, default=3)
    parser.add_argument("--worker", action="store_true", help="Run persistent NDJSON worker loop over stdin/stdout")
    args = parser.parse_args()

    if args.worker:
        run_worker_loop()
        return

    service = PackagingOCRPipelineService()
    candidates: List[Dict[str, Any]] = []
    if args.images_json and os.path.exists(args.images_json):
        candidates = json.loads(Path(args.images_json).read_text(encoding="utf-8"))
    elif args.image:
        candidates = [{
            "image_path": args.image,
            "image_source": "CLI_SUPPLIED",
            "explicit_packaging_evidence": args.explicit_packaging,
        }]

    result = service.inspect_candidates(
        candidates=candidates,
        category=args.category,
        engine_preference=args.engine,
        language_mode=args.lang,
        max_ocr_candidates=args.max_ocr_candidates,
    )
    print(json.dumps(result, ensure_ascii=False, indent=2, default=_json_default))


if __name__ == "__main__":
    main()
