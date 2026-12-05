# TrustSphere — Milestone 4.4 Implementation & Pre-Commit Verification Report

**Milestone:** M4.4 (OCR Evidence Reliability & Production Integration)  
**Branch:** `fix/unified-intelligence-engine`  
**Base Commit (`HEAD`):** `fdfb5c913a955d7f1b383e7b851e13eeee1d7a0a` (Local working tree uncommitted; halted cleanly prior to commit/push/deploy at Section 8 Stop Gate)  
**Pushed Remote SHA / PR URL:** *Pending authorization & CLI authentication* (`gh auth status`: logged out; isolated preview backend stop gate triggered)  
**Infrastructure Budget:** Strictly ₹0 · Local CPU (`RAPIDOCR_ONNX_CPU` + `WINRT_WINOCR` fallback)

---

## 1. Implemented M4.4 Workstreams

1. **Field-Level Confidence Calibration Protocol & Gate ([confidence_calibrator.py](src/ocr/confidence_calibrator.py), [evaluate_ocr_calibration.py](scripts/evaluate_ocr_calibration.py)):**
   - Implemented leak-free 5-fold `GroupKFold` (grouped by product/barcode ID) comparing uncalibrated raw CTC scores vs. L2-regularized **Platt Scaling** vs. **Isotonic Regression (PAVA)** on `Fit` (`Original Dev`: `29` annotated fields), model selection on `Validation` (`Remediation Dev`: `16` annotated fields), and single out-of-sample evaluation on `Blind Held-Out` (`42` annotated fields — untouched baseline).
   - Enforced strict promotion gates (`n_fit_val >= 200`, `val_ece <= 0.10`, `val_brier < raw_brier`, `hi_mixed_fields >= 20`). Promotion gate returned **`confidence_calibrated: false`** (`UNCALIBRATED_FEASIBILITY_INSUFFICIENT`: `INSUFFICIENT_SAMPLE_SIZE:45_lt_200`, `VALIDATION_ECE_ABOVE_CAP:0.1135_gt_0.1`, `INSUFFICIENT_HINDI_MIXED_FIELDS:14_lt_20`).
   - Empirical Calibration Summary ([ocr_calibration_feasibility_results.json](data/ocr_calibration_feasibility_results.json)):
     - Fit OOF 10-bin ECE: Raw `0.1188` vs. Platt `0.0856` vs. Isotonic `0.1266`.
     - Locked Held-Out (`n=42`) Brier Score: Raw `0.0700` `[0.0251, 0.1358]` → Platt **`0.0522`** `[0.0123, 0.1144]`, Isotonic `0.0572` `[0.0163, 0.1253]`.
     - Locked Held-Out (`n=42`) 10-bin ECE: Raw `0.0820` `[0.0607, 0.1797]` → Platt `0.0531`, Isotonic **`0.0377`** `[0.0239, 0.1349]`.
     - Held-Out by field/script (Raw → Platt / Isotonic): `mrp` (`n=5`): Brier `0.0308` → `0.0528 / 0.0907`; `batch_number` (`n=6`): Brier `0.1163` → `0.0458 / 0.0362`; `mfg_or_pkd_date` (`n=6`): Brier `0.0166` → `0.0007 / 0.0001`; `hi_mixed` (`n=5`): Brier `0.0731` → `0.0137 / 0.0227`, ECE `0.2519` → `0.0957 / 0.0993`.
2. **Strict Statutory Field Validation ([statutory_label_extractor.py](src/ocr/statutory_label_extractor.py)):**
   - Added 14-digit FSSAI structure validation (`FSSAI_PARTIAL_RE`) preserving truncated `8..13`-digit `Lic. No.` candidates in `candidate_values` with `EXTRACTED_UNVERIFIED_FORMAT` + `"TRUNCATED_FSSAI_LENGTH_UNDER_14_DIGITS"`.
   - Enforced chronological invariant `mfg_or_pkd_date <= expiry_or_best_before` when both complete calendar dates parse cleanly (`CHRONOLOGICAL_CONFLICT_MFG_AFTER_EXPIRY` preserves both raw dates & `candidate_values`).
   - Flagged month/year-only incomplete dates with `INCOMPLETE_DATE_DAY_MISSING` (`EXTRACTED_UNVERIFIED_FORMAT`).
3. **Versioned API Contract `4.4.0-ocr-v1` & Backward-Compatible Provenance ([packaging_ocr_service.py](src/ocr/packaging_ocr_service.py), [neural_ocr_service.ts](backend/src/modules/investigate/neural_ocr_service.ts), [ingest.service.ts](backend/src/modules/ingest/ingest.service.ts)):**
   - Added `contract_version: "4.4.0-ocr-v1"`, `admission_status`, `worker_queue_wait_ms`, `deduplicated_candidates_count`, `sku_or_model` wiring, `calibration_metadata`, `worker_rss_mb`, and per-field provenance (`source_image_sha256`, `source_image_url`, `source_candidate_index`, `orientation_recovered_deg`, `preprocessing_applied`, `reliability_band`, `validation_notes`) while preserving all legacy keys across investigation & ingest consumers.
4. **Listing vs. Packaging Conflict Engine ([neural_ocr_service.ts](backend/src/modules/investigate/neural_ocr_service.ts), [investigation_orchestrator.ts](backend/src/modules/investigate/investigation_orchestrator.ts), [InvestigationDetailPage.tsx](frontend/src/features/investigation/InvestigationDetailPage.tsx)):**
   - Implemented `evaluateListingPackagingConflicts()` classifying `mrp_status` (preserving `AMBIGUOUS_OCR_MRP`), `observed_price_exceeds_printed_mrp`, unit-normalized `net_quantity_status`, conservative `brand_relation_status` (`DIRECT_NAME_MATCH` vs `MARKETER_ENTITY_PRESENT_UNVERIFIED`), and `expiry_status` with strict `zero_penalty_applied: true` and `counterfeit_probability: null`.
5. **SSRF & Image-Fetch Security ([ssrf_image_fetcher.ts](backend/src/modules/investigate/ssrf_image_fetcher.ts), [packaging_classifier.py](src/ocr/packaging_classifier.py)):**
   - Hardened `prepareUrlCandidatesDetailed()` and `ingest.service.ts` `downloadImageSafe()` against IPv4/IPv6 private, loopback, link-local (`169.254.0.0/16`), CGNAT, and `::ffff:` mapped ranges; pinned socket DNS lookup against TOCTOU rebinding; manually re-validated every redirect hop (max `3`); enforced schemes/ports (`80`/`443`), separate connect (`3s`), read-idle (`3s`), total (`6s`), and global gallery (`8s`) timeouts; enforced MIME + magic-byte headers + `10 MB` compressed & `40 MP` (`10000 px`) decompression-bomb limits in both Node and Python; deduplicated SHA-256 hashes prior to spawning Python.
6. **Concurrency Admission & Resource Control ([ml_worker_admission.ts](backend/src/modules/investigate/ml_worker_admission.ts), [neural_nlp_service.ts](backend/src/modules/investigate/neural_nlp_service.ts), [neural_vision_service.ts](backend/src/modules/investigate/neural_vision_service.ts)):**
   - Enforced `maxConcurrentHeavyWorkers = 1` across `MURIL`, `CLIP`, and `OCR`, bounded queue `maxQueueDepth = 2`, wait cap `4,000 ms`, dynamic OCR circuit breaker `min(45000, 12000 + boundedCandidates * 8500)`, `max_ocr_candidates = 3`, and explicit `BUSY` / `TIMEOUT` / `MODEL_UNAVAILABLE` states.

---

## 2. Pre-Commit Verification Ledger

All checks executed sequentially on workspace code **after final edit**, with zero skipped or relaxed assertions:

| Verification Command | Exit Code | Verified Result |
| :--- | :---: | :--- |
| `npx --prefix backend ts-node backend/tests/milestone_4_4_reliability_security.test.ts` | `0` | **59/59 assertions PASSED** (SSRF IPv4/IPv6/redirect/scheme/port, MIME spoof, PNG bomb, >10MB, stalled timeout, SHA-256 dedup, E2E URL→OCR, field validation, conflict engine, concurrency `BUSY`/`TIMEOUT`, calibration check) |
| `npx --prefix backend ts-node backend/tests/milestone_4_3_ocr_integration.test.ts` | `0` | **73/73 assertions PASSED** |
| `npx --prefix backend ts-node backend/tests/ocr_packaging_benchmark.test.ts` | `0` | **6/6 test cases PASSED** |
| `npx --prefix backend ts-node backend/tests/milestone_4_2_vision_embedding.test.ts` | `0` | **21/21 assertions PASSED** |
| `npx --prefix backend ts-node backend/tests/milestone_4_2_remediation_e2e.test.ts` | `0` | **52/52 assertions PASSED** |
| `npx --prefix backend ts-node backend/tests/milestone_4_1_neural_nlp.test.ts` | `0` | **18/18 assertions PASSED** |
| `npx --prefix backend tsx backend/tests/ingest_api.test.ts` | `0` | **4/4 (100%) PASSED** |
| `.\.venv\Scripts\python.exe scripts/evaluate_ocr_calibration.py` | `0` | Saved feasibility calibration study (`confidence_calibrated: false`) |
| `.\.venv\Scripts\python.exe -m py_compile src/ocr/*.py scripts/benchmark_packaging_ocr.py scripts/evaluate_ocr_calibration.py` | `0` | Clean syntax compilation across all 7 OCR & calibration modules |
| `npm --prefix backend run build` (`tsc`) | `0` | Clean backend TypeScript compile (`0` errors) |
| `npm --prefix frontend run build` (`tsc -b && vite build`) | `0` | Built `2,594` Vite modules cleanly in `8.45s` |
| `git diff \| Select-String ...` secret scan | `0` | `0` credentials, API keys, or tokens leaked in diff; `backend/database/` untouched (`0` schema changes) |

### Model & Frozen Baseline Integrity Checksums (SHA-256 Verified)
- `models/clip_onnx/clip_vision_int8.onnx`: `0e57a6693f76249f564e672420de0c7b8bb3d55bdcbcb080499559eddeea9967`
- `models/muril_onnx/muril_multitask_absa_int8.onnx`: `7498a06658684b1260f7c7bb2004b11dba1c408a4e5d5bbb6b459c69e32a997d`
- `models/rapidocr/languages/english/rec.onnx`: `4e16deb22c4da6468bdca539b2cd3c8687825538b67109177c47d359ab994cd7`
- `models/rapidocr/languages/devanagari_v5/rec.onnx`: `2e895a63a7e08932c8b7b65d8bdb87f96b6f075a80c329ab98298ea0915ebf85`
- `data/ocr_packaging_ground_truth.json`: `541d30ed3c4279d20da62b08cca99856ca006aaf5d595ca4d4ccf34dc7438580` (`git diff`: clean/unmodified)
- `data/ocr_packaging_heldout_ground_truth.json`: `7d7e711c3c54d5f847fd81762616bf2ae062152ad47f05c3e8ac38a1ce88f8ec` (`git diff`: clean/unmodified)
- `data/ocr_heldout_benchmark_results.json`: `652257189dc91bae6f942b6a55b00dde390f403c98aba214f0d07d5fe697ee7e` (`git diff`: clean/unmodified)

---

## 3. Resource, Concurrency & Latency Measurements

Captured locally without censoring failed/`BUSY`/`TIMEOUT` requests:
- **Single-Request Cold Subprocess & RSS Footprints:**
  - `MuRIL INT8` standalone cold start: `21,024.3 ms` process time (`111.31 ms` inference time).
  - `CLIP INT8` orchestrator call: `831–1,185 ms`.
  - `RapidOCR ONNX` single-image worker Peak RSS: **`135.01–145.51 MB`** (fixture E2E & burst), Node parent RSS: **`73.23 MB`** (combined peak `~218.7 MB < 450 MB` limit).
- **SSRF-Hardened Gallery Fetch (6 × 3-URL local batches, SHA-256 dedup):** `P50 = 13 ms`, `P95 = 36 ms`.
- **8-Request Concurrent Burst (`maxConcurrent=1, maxQueueDepth=2, maxQueueWaitMs=4000`):**
  - Outcomes: `1 EXECUTED` (`19,166 ms` cold spawn + extraction), `2 TIMEOUT` (`4,009 ms` bounded queue timeout → `OCR_TIMEOUT`), `5 BUSY` (`19 ms` shed → `OCR_BUSY`).
  - Uncensored All-Request Latency: **`P50 = 19 ms`, `P95 = 19,166 ms`, `P99 = 19,166 ms`**.
  - Queue Wait Percentiles: **`P50 = 0 ms`, `P95 = 4,009 ms`**.
  - Note: Under local 4-request test burst (`task-47186`), `2` executed (`3,200 ms`, `6,413 ms`), `1` timed out (`3,999 ms`), `1` shed `BUSY` (`12 ms`).

---

## 4. Known Limitations & Stop-Gate Halting Status

1. **Confidence Calibration Remains `false`:** Current annotated dev+validation size (`45` fields) is below the `>= 200` field gate (`UNCALIBRATED_FEASIBILITY_INSUFFICIENT`).
2. **Cold-Start Sensitivity under Simultaneous Heavy Models:** MuRIL (`238.4 MB`) cold subprocess load approaches `21s` (just inside its `30s` circuit breaker when run cleanly, but can trip under concurrent disk load).
3. **Deployment & Push Stop Gate Triggered (Section 8):** Halted cleanly prior to GitHub commit/push and live preview deployment because:
   - `vercel.json` builds **only** `frontend/dist` and proxies `/api/*` via `api/proxy.js` to a single production Render backend (`render.yaml`: `ai-marketplace-backend`, `rootDir: backend`, connected to production TiDB without bundled Python ONNX workers). Deploying a preview or updating Render risks production TiDB state and leaves backend/Python OCR changes un-deployed unless an isolated staging backend/DB/ML target is explicitly provisioned.
   - `gh auth status` and `vercel whoami` are both logged out (`vercel-plugin_vercel` also awaits user sign-in).
