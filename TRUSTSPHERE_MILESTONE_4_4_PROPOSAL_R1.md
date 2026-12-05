# TrustSphere — Milestone 4.4 Revised Technical Proposal (R1)

**Status:** Revised Architecture Specification (`R1`) · Pre-Implementation Baseline  
**Branch:** `fix/unified-intelligence-engine`  
**Base Commit (`HEAD`):** `fdfb5c913a955d7f1b383e7b851e13eeee1d7a0a`  
**Budget & Execution:** Strictly ₹0 · Local CPU ONNX Runtime (`RAPIDOCR_ONNX_CPU` + `WINRT_WINOCR` fallback)  
**Prerequisite Closure:** **M4.3-R2 CONDITIONALLY CLOSED** (All 8 closure conditions preserved verbatim).

---

## 1. Revised Workstream Scope

M4.4 hardens packaging OCR evidence for production reliability without touching trust-score weights, database schemas, or paid infrastructure:

1. **Workstream A — Field-Level Confidence Calibration Protocol:** Treats `n >= 40` as an initial feasibility split only, separates calibration fit, validation selection, and locked blind evaluation, compares Platt scaling vs. Isotonic regression across out-of-fold predictions, evaluates per-field (`mrp`, `batch_number`, `mfg_or_pkd_date`, `licence_registrations`, `net_quantity`) and per-script (`hi`, `mixed`, `en`), and retains `confidence_calibrated: false` until strict ECE/Brier gates pass.
2. **Workstream B — Strict Statutory Field Validation & Preservation:** Preserves `raw_ocr_text` and all `candidate_values` even on validation failure; rejects `<14`-digit truncated FSSAI strings cleanly while keeping candidates; enforces chronological `mfg_or_pkd_date <= expiry_or_best_before` when both are confidently extracted; flags incomplete/ambiguous dates as `EXTRACTED_UNVERIFIED_FORMAT`; fixes `(res as any).sku_or_model` wiring drift.
3. **Workstream C — Versioned API Contract (`v1.1`) & Backward-Compatible Provenance:** Introduces `contract_version: "4.4.0-ocr-v1"` alongside full legacy field compatibility for `InvestigationDetailPage.tsx` and `ingest.service.ts`; adds per-field source SHA-256, URL, candidate index, crop/rotation lineage, and model version.
4. **Workstream D — Conservative Listing vs. Packaging Conflict Matrix:** Distinguishes exact matches, discrepancies (listing MRP vs printed MRP, observed price exceeding printed MRP, unit-normalized net quantity mismatch, expired best-before date), OCR ambiguity (`AMBIGUOUS_MULTIPLE_CANDIDATES`), and marketer-vs-brand entity non-equivalence without inferring fraud or applying score penalties.
5. **Workstream E — SSRF & Decompression-Bomb Hardened Image Fetcher:** Validates DNS resolution against IPv4/IPv6 private, loopback, link-local, CGNAT, and reserved CIDR ranges before connection and across every redirect hop; restricts ports (`80`/`443`), schemes (`http`/`https`), MIME types, encoded bytes (`<= 10 MB`), decoded pixel dimensions (`<= 40 MP`), and deduplicates SHA-256 hashes prior to inference.
6. **Workstream F — Bounded Admission, Concurrency & Degraded-Service Control:** Replaces unbounded concurrent spawns with an admission-controlled worker gate (`max_concurrent_heavy_workers = 1`, bounded waiting queue `max_queue = 2`, wait timeout `<= 4,000 ms`) emitting explicit `BUSY`, `TIMEOUT`, and `MODEL_UNAVAILABLE` states and zero negative trust penalty.
7. **Workstream G — Full-Lifecycle Latency & RSS Measurement Protocol:** Separately measures and reports fetch latency, model init, queue wait, inference P50/P95/P99, timeout/degraded rates, and complete process-tree RSS (including native ONNX + WinRT heaps) under single and concurrent workloads without censoring failed/timed-out requests.

---

## 2. Threat Model & Security Test Matrix

| Threat Vector | Vulnerability Pre-M4.4 | Mandatory Control (M4.4) | Deterministic Adversarial Fixture Test |
| :--- | :--- | :--- | :--- |
| **SSRF (IPv4 Private / Loopback / Metadata)** | `prepareUrlCandidates()` accepts arbitrary URLs | Block `127.0.0.0/8`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `169.254.0.0/16`, `100.64.0.0/10`, `0.0.0.0/8` | Local test attempts `http://127.0.0.1:<port>/...` & `http://169.254.169.254/...` -> rejected `SSRF_BLOCKED_PRIVATE_IP` before socket open |
| **SSRF via IPv6 / IPv4-mapped IPv6** | No `dns.lookup` IP inspection | Block `::1`, `fc00::/7`, `fe80::/10`, `::ffff:127.0.0.0/104`, `::ffff:10.0.0.0/104` | Test `http://[::1]/...` & `http://[::ffff:127.0.0.1]/...` -> rejected |
| **SSRF via Open Redirect / DNS Rebinding** | Default `fetch` follows redirects blindly | `redirect: 'manual'` (max `3` hops); re-validate protocol, port, hostname, and resolved IP on every hop using pinned IP check | Local fixture returns `302 Location: http://127.0.0.1:<port>/secret` -> blocked `SSRF_REDIRECT_BLOCKED` |
| **Disallowed Scheme / Non-Standard Port** | No explicit port restriction | Allow only `http:` / `https:` on ports `80` / `443` (with explicit opt-in test flag only for injected loopback harness `allowTestLoopbackFixtures` disabled by default) | Test `file:///etc/passwd`, `ftp://...`, `https://example.com:22/` -> rejected `DISALLOWED_SCHEME_OR_PORT` |
| **Slowloris / Partial Stream Exhaustion** | Single `5s` total `AbortController` | Separate connect/header timeout (`3,000 ms`), body read idle timeout (`3,000 ms`), total request cap (`6,000 ms`) | Local fixture stalls headers / trickles body -> cleanly aborts & returns `IMAGE_DOWNLOAD_FAILED` (`FETCH_TIMEOUT`) |
| **MIME Spoofing (HTML/SVG/Executable as `.jpg`)** | Blind `resp.arrayBuffer()` without magic-byte decode check | Check `Content-Type: image/(jpeg\|png\|webp\|bmp\|tiff)` AND Pillow/magic-byte decode check | Local fixture serves HTML with `Content-Type: image/jpeg` -> rejected `INVALID_IMAGE_FORMAT` |
| **Decompression Bomb / Huge Canvas OOM** | Unbounded pixel decode before classifier | Cap compressed payload `<= 10 MB`, `Image.MAX_IMAGE_PIXELS = 40_000_000`, reject decoded dimension `w*h > 40 MP` or `max(w,h) > 10000` | Local fixture serves high-dimension PNG bomb / >10 MB payload -> cleanly rejected `DECOMPRESSION_BOMB_OR_OVERSIZED` |
| **Duplicate CDN Angles** | Re-runs classifier & OCR on identical images | Compute SHA-256 in Node before spawning Python; deduplicate repeated hashes with provenance link | Local fixture serves identical bytes on 2 URLs -> `1` inference run + deduplicated citation |

---

## 3. Calibration Dataset & Statistical Acceptance Protocol

### Split Architecture (Strict Zero-Leakage)
1. **Calibration Fit Set (`data/ocr_calibration_fit.json`, Initial Feasibility `n >= 40` crops / `>= 120` fields):** Newly curated unseen Indian packaging crops spanning all target fields and degradation strata (`0` overlap with M4.3 Dev, Remediation Dev, or Blind Held-Out).
2. **Model-Selection Validation Set (`data/ocr_calibration_val.json` / 5-fold GroupKFold by barcode/product):** Prevents single-product leakage across augmented or multi-angle shots of the same SKU; selects between **Platt Scaling (L2-regularized Logistic Regression)** and **Isotonic Regression (PAVA)**.
3. **Final Calibration Evaluation (Original Blind Held-Out `data/ocr_packaging_heldout_ground_truth.json`, unmodified):** Used **only** for out-of-sample ECE/Brier reporting (never fit!).

### Metrics & Acceptance Gates (`confidence_calibrated: true` Eligibility)
- Report separately overall and stratified by (`mrp`, `batch_number`, `mfg_or_pkd_date`, `licence_registrations`, `net_quantity`) and (`en`, `hi`, `mixed`):
  - **10-bin Expected Calibration Error (ECE)** + **95% Bootstrap CI** (`n_boot = 1,000`)
  - **Brier Score** & **Brier Skill Score** vs. prior base rate
  - **Reliability Diagram bin table** (`bin_range, count, mean_pred, empirical_acc`)
- **Mandatory Acceptance Criteria to flip `confidence_calibrated: true`:**
  1. Overall out-of-fold Brier score strictly improves over raw CTC baseline AND uncalibrated prior.
  2. Out-of-fold ECE `<= 0.10` with calibration sample count `>= 200` field instances spanning at least `3` batches/barcodes per stratum.
  3. **If criteria do NOT pass on the initial `n >= 40` feasibility split**, the system MUST **keep `confidence_calibrated: false`** and report `confidence_calibration_status: "UNCALIBRATED_FEASIBILITY_INSUFFICIENT"` alongside empirical ECE/Brier diagnostics cleanly!

---

## 4. Versioned API Contract & Backward Compatibility (`4.4.0-ocr-v1`)

- **Top-Level Additions to `PackagingOCRResult` (`v1.1`, strictly additive — zero breaking removals):**
  - `contract_version: "4.4.0-ocr-v1"`
  - `fetch_metrics`: `{ attempted, succeeded, failed, deduplicated, ssr_blocked, duration_ms }`
  - `admission_status`: `'EXECUTED' | 'BUSY' | 'TIMEOUT' | 'MODEL_UNAVAILABLE'`
  - `worker_queue_wait_ms: number`
  - `calibration_metadata`: `{ calibrated: boolean, status: string, calibrator_type: string | null, ece_reference: number | null }`
  - `listing_conflicts`: `{ mrp_status, observed_price_exceeds_mrp, net_quantity_status, brand_relation_status, expiry_status, conflicts_count, summary_notes[] }`
- **Per-Field Additions (`StatutoryFieldEvidence`):**
  - `source_image_sha256: string`, `source_image_url: string | null`, `source_candidate_index: number`, `orientation_recovered_deg: number`, `preprocessing_applied: string[]`, `calibrated_confidence: number | null`, `reliability_band: 'HIGH_CORROBORATED' | 'MEDIUM_HEURISTIC' | 'LOW_DEGRADED_CROP' | 'AMBIGUOUS' | 'UNVERIFIED'`, `validation_notes: string[]` (preserving raw text + all `candidate_values`).
- **Backward Compatibility & Legacy Audit:** Preserve existing `compliance_status`, `packaging_identification_status`, `detected_mrp`, `fields`, `evidence_separation`, `zero_penalty_applied: true`, `counterfeit_probability: null` keys verbatim so `InvestigationDetailPage.tsx` and existing test suites pass untouched; map [ingest.service.ts](backend/src/modules/ingest/ingest.service.ts#L335-L341) consumer cleanly onto `OCR_SERVICE_UNAVAILABLE` / M4.3–M4.4 canonical semantics without breaking extension ingestion routes.

---

## 5. Resource & Concurrency Control Model

- **Shared Admission Controller (`MLWorkerAdmissionController`):** Coordinates heavy Python bridges (`NeuralNlpService`, `NeuralVisionService`, `NeuralOCRService`) inside Node:
  - `maxConcurrentHeavyWorkers = 1` (prevents MuRIL `238.4 MB` + CLIP `95.8 MB` + RapidOCR `~155 MB` RSS co-residency).
  - `maxQueueDepth = 2` (hard admission cap — rejects `4th+` simultaneous request immediately with explicit `BUSY` state rather than unbounded FIFO accumulation).
  - `maxQueueWaitMs = 4000` (waiters timing out before acquiring slot transition directly to `TIMEOUT` fallback with `zero_penalty_applied: true`).
  - **Dynamic Execution Budget:** `execTimeoutMs = min(45000, 10000 + candidateCount * 7500)`.
  - **Worker Process RSS Instrumentation:** Capture parent + child process-tree `WorkingSet`/`RSS` inside Python (`psutil`) and Node stress tests cleanly — never claiming `<= 450 MB` until directly measured under concurrent load.

---

## 6. Performance Measurement Methodology

Every stress and acceptance benchmark reports:
- **Fetch Stage Separately:** Connect/read latency, MIME/magic-byte check overhead, SHA-256 dedup savings.
- **Model Init & Queue Stages:** `queue_wait_ms`, `model_init_ms`, `warmup_ms`.
- **End-to-End Distribution (Inclusive of Failed/Timed-Out/BUSY Requests — Zero Censoring):** P50, P95, P99 latency, timeout rate %, BUSY rejection rate %, fallback rate %, Peak Worker Process RSS (`MB`).

---

## 7. Rollback & Backward-Compatibility Strategy

- Additive `contract_version: "4.4.0-ocr-v1"` preserves 100% compatibility with existing M4.2/M4.3 consumers.
- `enableConfidenceCalibration` & `MLWorkerAdmissionController` queue caps default conservatively and fail open to `zero_penalty_applied: true` degraded provenance (`OCR_FAILED` / `BUSY` / `TIMEOUT` / `MODEL_UNAVAILABLE`), never failing the surrounding product investigation or imposing negative trust points.
- Feature branch isolation (`fix/unified-intelligence-engine` PR to `main`, zero schema migrations) enables single-commit revert without touching database tables or existing M4.2/M4.3 frozen benchmarks.

---

## 8. Exact Git State & Pre-M4.4 Baseline File Inventory

Verified `2026-12-01` at `HEAD`: `fdfb5c913a955d7f1b383e7b851e13eeee1d7a0a` on branch `fix/unified-intelligence-engine`:
- **Tracked Modified (17):** `backend/src/modules/ingest/ingest.service.ts`, `backend/src/modules/investigate/{decoupled_trust_engine,investigate.schemas,investigate.service,investigation_orchestrator,review_nlp_engine,seller_trust_service,url_retriever}.ts`, `backend/src/modules/investigate/marketplace_adapters/adapter_interface.ts`, `extension/adapters/{ajio,amazon,croma,decathlon,flipkart,myntra}.js`, `frontend/src/features/investigation/{InvestigationDetailPage,InvestigationWorkspacePage}.tsx`.
- **Untracked Code & Models:** `backend/src/modules/investigate/{neural_nlp_service,neural_ocr_service,neural_vision_service,reference_catalog}.ts`, `src/{nlp,cv,ocr}/*.py`, `scripts/{benchmark_packaging_ocr,export_clip_vision_onnx,export_muril_onnx,remediate_authentic_catalog}.py`, `models/{muril_onnx,clip_onnx,rapidocr}/`, `data/{ocr_*,authentic_reference_catalog_50.json}`, `backend/tests/{milestone_4_*,ocr_packaging_benchmark,*remediation*,*verification*}.ts`.
- **Hosting & Isolation Finding (Pre-Deployment Check):** [vercel.json](vercel.json) builds `frontend/dist` + [api/proxy.js](api/proxy.js), forwarding `/api/*` to a single Render Free backend ([render.yaml](render.yaml): `ai-marketplace-backend`, `rootDir: backend`, TiDB `DB_PORT=4000`) without an isolated staging DB or bundled Python ML container on Render unless explicitly provisioned.
