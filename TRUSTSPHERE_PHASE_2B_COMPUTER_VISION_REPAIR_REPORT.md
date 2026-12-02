# TrustSphere — Phase 2B: Computer Vision Repair & Validation Report

**Branch:** `fix/unified-intelligence-engine`  
**Base Commit:** `4c4c5c11df21a3db31fc20c82c7ded38ac95f0c1` (all changes remain uncommitted locally per restrictions)  
**Local Runtime Environment:** Frontend `http://localhost:3000/`, Backend `http://localhost:5000/`, Local MySQL 8.4 `127.0.0.1:3306`

---

## 1. Background Task & Process Diagnostic Summary

1. **`task-48067` (`milestone_4_3_ocr_integration.test.ts` — Hung Process):**
   - **PIDs:** `21376` (`node`), `13568` (`cmd.exe`), `17700` (`node`), `17768` (`node`), plus child Python `--worker` PIDs `15736` and `20804` (`619.48s` CPU, `40.1 MB` RAM).
   - **Runtime & Last Output:** Started `08:31:54`; printed `ALL MILESTONE 4.3 TESTS PASSED: 73/73 assertions verified!` at `08:33:46`, then hung on exit for `~10m` due to open `neuralOcrService` Python worker stdio pipes and MySQL pool handles.
   - **Action & Status:** Terminated `task-48067` and orphaned PIDs (`20804`, `15736`, `21376`, `17700`, `17768`). Fixed stream destruction + idle shutdown (`shutdownWorker()`) in `neural_ocr_service.ts` and `finally` pool/worker cleanup in `milestone_4_2_remediation_e2e.test.ts`, `milestone_4_3_ocr_integration.test.ts`, and `milestone_4_4_reliability_security.test.ts`. Re-ran cleanly to exit code `0`.
2. **`task-47334` (MySQL 8.4 daemon):** PIDs `10848` / `17632` (`50.97s`–`51.75s` CPU, `17.8 MB` RAM), listening on `127.0.0.1:3306`. Preserved untouched (`HEALTHY`).
3. **`task-47264` (Vite frontend daemon):** PIDs `11812` / `10204` / `7404` (`33.30s` CPU, `26.9 MB` RAM), listening on `[::1]:3000`, `http://localhost:3000/` returned HTTP `200` (`1,362` bytes). Preserved untouched (`HEALTHY`).
4. **`task-47262` (Backend `tsx watch` daemon):** PIDs `352` / `7056` / `4784` / child `16064` (`2.91s` CPU, `43.7 MB` RAM), listening on `0.0.0.0:5000`, `http://localhost:5000/api/v1/health` returned HTTP `200` (`{"status":"healthy","database":{"status":"connected"}}`). Preserved untouched (`HEALTHY`).

---

## 2. Root Causes Diagnosed & Before/After Fixes

### A. Bug A — Nearest-Neighbor `Guava` Leaked as `predicted_brand` Under `VISUAL_SIMILARITY_ONLY`
- **Before:** In `backend/src/modules/investigate/investigation_orchestrator.ts`, nearest-neighbor `best_matching_reference.brand` was blindly assigned into `zero_shot_vision.predicted_brand`, and `best_matching_reference.category` could overwrite canonical taxonomy. `InvestigationDetailPage.tsx` rendered `{s6?.zero_shot_vision?.predicted_brand || s1.brand} ({s6?.zero_shot_vision?.predicted_category})` — showing `"Guava (Footwear)"` for an uncatalogued Decathlon shoe even when CLIP returned `VISUAL_SIMILARITY_ONLY`.
- **After:**
  - Separated schema fields across `clip_onnx_inference.py`, `neural_vision_service.ts`, `investigation_orchestrator.ts`, and `investigateService.ts`: `predicted_category`, `predicted_brand`, `predicted_model`, `matched_reference_brand`, `matched_reference_model`, `visual_similarity_score`, and `identity_verification_status`.
  - `predicted_brand` and `predicted_model` are now populated **only** when CLIP verifies `EXACT_PRODUCT_MATCH` or `POSSIBLE_VARIANT_MATCH`; under `VISUAL_SIMILARITY_ONLY`, `VISUAL_DISPARITY`, or `REFERENCE_UNAVAILABLE`, `predicted_brand` remains `null` and `identity_verification_status` is set to `UNVERIFIED_VISUAL_SIMILARITY_ONLY` / `IDENTITY_MISMATCH` / `REFERENCE_UNAVAILABLE`.
  - Normalized categories cleanly via `classifyCanonicalCategory()` into TrustSphere's canonical taxonomy (`Footwear`, `Watches`, `Electronics`, `Clothing`, `Bags`, `Beauty`, `Home Appliances`, `Accessories`, `General Merchandise`), including mapping `'Audio'` -> `'Electronics'`.

### B. Bug B — `reference_image_url` Set to `bestRef.source_authority` (`"OFFICIAL_CATALOG_ASSET"`)
- **Before:** `investigation_orchestrator.ts` set `reference_image_url: bestRef.source_authority || 'OFFICIAL_CATALOG_ASSET'`, placing a non-URL authority label into `<img src="...">`. Additionally, `clip_onnx_inference.py` omitted `source_url`, `source_name`, `local_image_path`, and `reference_status` from `best_matching_reference`, and 14 of the 20 verified entries in `data/authentic_reference_catalog_50.json` store product page URLs (`http://www.flipkart.com/.../p/...`) as `source_url` alongside verified local assets (`data/reference_catalog_images/*.jpg`).
- **After:**
  - `src/cv/clip_onnx_inference.py` now returns `source_url`, `source_name`, `local_image_path`, `reference_status`, and `identity_verification_status`.
  - Added strict helper `resolveVerifiedReferenceImageUrl()` in `investigation_orchestrator.ts`: accepts `source_url` only if it matches a direct image URL (`jpg|jpeg|png|webp|avif`), otherwise serves verified catalog JPEGs via read-only `GET /api/v1/investigate/reference-asset/:sku` (`investigate.routes.ts` / `investigate.controller.ts`), and returns `null` (explicitly unavailable) for `REFERENCE_UNAVAILABLE` entries or missing/non-image URLs. Never substitutes `source_authority`, labels, or SKUs.
  - Separated provenance fields in API & UI: `reference_image_url`, `reference_image_available`, `reference_source`, `reference_source_url`, `reference_authority`, `reference_image_hash` (64-char SHA-256), and `reference_product_identity`.

### C. Listing Image Download Bug on Node 24 (`Invalid IP address: undefined`)
- **Found & Fixed:** `safeFetchSingleImage()` in `backend/src/modules/investigate/ssrf_image_fetcher.ts` implemented custom DNS pinning `lookup: (_hostname, _lookupOpts, cb) => cb(null, target.pinnedIp, target.family)`, ignoring Node 24's `{ all: true }` happy-eyeballs option and causing external HTTPS image downloads (e.g., `https://contents.mediadecathlon.com/p2819204/.../p2819204.jpg`) to fail with `FETCH_ERROR:Invalid IP address: undefined`. Returning `[{ address: target.pinnedIp, family: target.family }]` when `lookupOpts.all` is truthy restored live listing image retrieval for both CLIP CV and Packaging OCR.

### D. Frontend Computer Vision UI Corrections (`InvestigationDetailPage.tsx`)
- Replaced `"Recognized Brand"` fallback behavior with separated **Product Category** (`Footwear`) and **CV Brand & Identity** (`Unverified (Visual Similarity Only)` + `Declared: DECATHLON · Nearest ref: ...`).
- Rendered Mode A side-by-side comparison across all CLIP verdicts, displaying real listing image, verified reference image (or explicit `"Manufacturer Reference Image Unavailable"` fallback if `null` or `onError`), identity-distinction warning banner under `VISUAL_SIMILARITY_ONLY`, CLIP cosine similarity percentage, image quality metrics, separated `reference_source`, `reference_authority`, `reference_image_hash`, `reference_product_identity`, and limitations (`counterfeit_probability: null`). Added `flex-wrap` and `break-all` wrapping on the identity badge and authority value after live visual inspection at 1440px.

---

## 3. CLIP Inference & Identity Verdict Results Verified

### Real URL End-to-End Check (`https://www.decathlon.in/p/8832420/men-running-shoes-jogflow-190-1-navy-blue`, Live Browser `inv_5d43a677c0864da3` & Test Run `inv_f8f72ba1d1a1420f`)
- **Listing Image Downloaded & Decoded:** `https://contents.mediadecathlon.com/p2819204/e914efe1c17799b3bc4568763c5a1465/p2819204.jpg` (`2048 x 2048px`, `HIGH_RES`, `Sharp / Studio Quality`).
- **CLIP ViT-B/32 Inference:** `CLIP_VIT_B32_VISION_INT8` (`SUCCESS`, 512-d L2-normalized embedding, `1193ms` in UI run / `1055ms` in CLI test).
- **Nearest Catalog Reference Matched:** `Puma — Puma Smash V2 L Unisex Casual Sneaker Shoes (SKU: 365215-01)` (`VISUAL_SIMILARITY_ONLY`, cosine `0.82` / `82%`).
- **Separated Identity Fields:**
  - `predicted_category`: `"Footwear"`
  - `predicted_brand`: `null` (declared brand `DECATHLON` preserved separately; `"Guava"` / `"Puma"` never promoted to `predicted_brand`)
  - `predicted_model`: `null`
  - `matched_reference_brand`: `"Puma"`
  - `identity_verification_status`: `"UNVERIFIED_VISUAL_SIMILARITY_ONLY"`
- **Reference Provenance:**
  - `reference_image_url`: `https://m.media-amazon.com/images/I/71D9ImsvEtL._SY695_.jpg` (loaded `167.6x167.6px` cleanly in live UI)
  - `reference_authority`: `OFFICIAL_MANUFACTURER_ASSET`
  - `reference_image_hash`: `f40635bb6c6763e41b2314b6da9f460b29b9a7554379ca3a0f07744aa9fde4e9`
- **HTTP Asset Endpoint Check:** `GET http://localhost:3000/api/v1/investigate/reference-asset/1805NM01` returned HTTP `404` (`{"status":"error","message":"Verified reference image unavailable for this SKU.","reference_status":"REFERENCE_UNAVAILABLE"}`).

### CLIP Identity Matrix (`phase_2b_cv_repair.test.ts` & `milestone_4_2_remediation_e2e.test.ts`)
- **Exact product reference (`Sonata 77083PP01`):** `EXACT_PRODUCT_MATCH`, cosine `1.0000`, `predicted_brand: "Sonata"`, `VERIFIED_EXACT_MATCH`, `reference_image_url: https://m.media-amazon.com/images/I/71cKygr4oUL._SX679_.jpg`.
- **Same-category different SKU (`klaur_melbourne_boots.jpg` vs Kielz SKU `356K9ZRUHW5N`):** `VISUAL_SIMILARITY_ONLY` (cosine `0.8880` to target, `matched_top_candidate: false`).
- **Similar-looking unrelated brand (`Sonata` image with declared brand `Titan`):** `VISUAL_SIMILARITY_ONLY`, `UNVERIFIED_VISUAL_SIMILARITY_ONLY`.
- **Cross-category disparity (`TAG Heuer` Watch vs Boots `356K9ZRUHW5N`):** `VISUAL_DISPARITY`, target similarity `0.5391`, `IDENTITY_MISMATCH`.
- **Missing reference (`Titan 1805NM01`):** `REFERENCE_UNAVAILABLE`, similarity `null`, zero trust penalty.
- **Broken/unavailable URL resolver & UI `onError` (`cvSectionDisplay.test.tsx`):** `resolveVerifiedReferenceImageUrl()` returns `{ url: null, available: false }` and UI switches to explicit `"Manufacturer Reference Image Unavailable"` without broken `<img>` elements.

---

## 4. OCR Cold-Start vs Warm Latency Investigation & Fix

- **Measured Separate Stages (`packaging_ocr_service.py` on `8901052034598_ingredients_en.jpg`):**
  - Python import (`import_ms`): `428.9 ms`
  - ONNX RapidOCR model + WinRT init (`init_ms`): `7,730.1 ms`
  - First cold inference incl. ONNX Runtime JIT warmup (`cold_infer_ms`): `19,338.0 ms` (total cold pipeline `~27.1s`, explaining the prior `26,478 ms` > `20,500 ms` 1-image timeout when every `inspectPackaging()` call spawned a cold Python process)
  - Second warm inference (`warm_infer_ms`): `11,287.8 ms` (`det_ms: 1,291.14`, `en_rec_ms: 4,448.79`, `hi_rec_ms: 347.49`) — well within the `20,500 ms` budget.
- **Architectural Fix (`packaging_ocr_service.py` + `neural_ocr_service.ts`):**
  - Added `--worker` NDJSON persistent warm-worker mode in `src/ocr/packaging_ocr_service.py` so RapidOCR ONNX models stay loaded across requests (`PERSISTENT_WARM_WORKER`) instead of re-incurring the `7.73s` init + ONNX warmup per request.
  - Separated cold-init (`18s` worker init wait) + one-time first-inference ORT warmup allowance (`+12s` only while `!workerWarmed`) from the strict warm inference budget (`Math.min(45000, 12000 + boundedCandidates * 8500)` = `20.5s` for 1 image), while preserving degraded fallback (`OCR_TIMEOUT` / `OCR_FAILED`, `zero_penalty_applied: true`, `counterfeit_probability: null`) and clean stream destruction / idle shutdown (`shutdownWorker()`).

---

## 5. Verification Suite & Build Summary (All Exited Cleanly With Code `0`)

| Check / Suite | Outcome | Exit Code | Details |
|---|---|---|---|
| `npm --prefix backend run build` (`tsc`) | PASS | `0` | Zero TypeScript errors |
| `npm --prefix frontend test` (`vitest run`) | PASS | `0` | `9` files, `36/36` tests passed (incl. `cvSectionDisplay.test.tsx`) |
| `npm --prefix frontend run build` (`tsc -b && vite build`) | PASS | `0` | Production bundle built (`dist/`, `14.47s`) |
| `backend/tests/phase_2b_cv_repair.test.ts` | PASS | `0` | `4/4` tests passed (real Decathlon URL download + CLIP + identity matrix + taxonomy) |
| `backend/tests/milestone_4_2_vision_embedding.test.ts` | PASS | `0` | `21/21` assertions passed |
| `backend/tests/milestone_4_2_remediation_e2e.test.ts` | PASS | `0` | `52/52` assertions passed cleanly (`finally` pool close fixed exit hang) |
| `backend/tests/milestone_4_3_ocr_integration.test.ts` | PASS | `0` | `73/73` assertions passed (`Test 1` `14,088.15ms` via warm worker, clean exit) |
| `backend/tests/milestone_4_4_reliability_security.test.ts` | PASS | `0` | `59/59` assertions passed (`EXECUTED`, `102.36 MB` RSS, `BUSY`+`EXECUTED` burst) |
| `backend/tests/real_review_extraction_provenance.test.ts` | PASS | `0` | `13/13` tests passed (run cleanly in `task-48128`; no NLP/review files edited afterward) |

---

## 6. Files Modified / Added for Phase 2B

- `src/cv/clip_onnx_inference.py`
- `src/ocr/packaging_ocr_service.py`
- `backend/src/modules/investigate/neural_vision_service.ts`
- `backend/src/modules/investigate/neural_ocr_service.ts`
- `backend/src/modules/investigate/ssrf_image_fetcher.ts`
- `backend/src/modules/investigate/investigate.controller.ts`
- `backend/src/modules/investigate/investigate.routes.ts`
- `backend/src/modules/investigate/investigation_orchestrator.ts`
- `backend/tests/milestone_4_2_remediation_e2e.test.ts`
- `backend/tests/milestone_4_3_ocr_integration.test.ts`
- `backend/tests/milestone_4_4_reliability_security.test.ts`
- `backend/tests/phase_2b_cv_repair.test.ts` *(new)*
- `frontend/src/services/investigateService.ts`
- `frontend/src/features/investigation/InvestigationDetailPage.tsx`
- `frontend/src/test/cvSectionDisplay.test.tsx` *(new)*

---

## 7. Outstanding Limitations

1. **Curated Catalog Scope (30 Entries):** `data/authentic_reference_catalog_50.json` contains 30 curated catalog SKUs (`20` `VERIFIED`, `10` `REFERENCE_UNAVAILABLE`). Brands absent from that catalog (e.g., `DECATHLON`) resolve honestly to their closest visual neighbor (`VISUAL_SIMILARITY_ONLY` / `UNVERIFIED_VISUAL_SIMILARITY_ONLY`) rather than an exact catalog reference.
2. **External Reference Asset Availability:** Where a curated catalog entry's `source_url` is a marketplace HTML page rather than a direct image, the backend serves its SHA-256 verified local file via `/api/v1/investigate/reference-asset/:sku`; external CDN URLs remain subject to third-party availability (caught client-side via `onError`).
3. **Cold First OCR Pass:** The initial cold Python spawn + ONNX Runtime first-pass JIT warmup takes `~27s` once per worker lifecycle; subsequent warm OCR inferences complete in `~11–14s`.
