# TrustSphere — Emergency Phase 2A: Review Retrieval & NLP Repair Report

**Branch:** `fix/unified-intelligence-engine`  
**Base Commit:** `4c4c5c11df21a3db31fc20c82c7ded38ac95f0c1` (all edits kept uncommitted locally per instructions)  
**Environment:** Frontend `http://localhost:3000/`, Backend `http://localhost:5000/`, Local MySQL 8.4 `127.0.0.1:3306`  
**Scope Completed:** Phase 2A — Review Retrieval, Provenance Accounting, Multilingual Deterministic ABSA (`review_nlp_engine.ts`), and `InvestigationDetailPage.tsx` UI Repair (Computer Vision Phase 2B awaits authorization after review of this report).

---

## 1. Root Causes Identified

1. **Decathlon `0` Written Reviews Retrieved:**
   - Decathlon's SSR SvelteKit HTML leaves the client review container (`<section id="reviews"><div data-test-id="pdp-reviews-desktop:product-desktop-container-7">`) empty in server-rendered HTML; genuine customer reviews are loaded asynchronously from Decathlon India's public v4 reviews API (`GET https://www.decathlon.in/services/be/reviews/api/v4/decathlon.product:{productId}?range=0-19` with `X-Country: IN`, returning HTTP `206` JSON).
2. **Decathlon Slug vs JSON-LD Identity Conflict (`men-running-shoes` vs `Women Running...`):**
   - `GET https://www.decathlon.in/p/8832420/men-running-shoes-jogflow-190-1-navy-blue` redirects / canonicalizes via `<link rel="canonical">` to `https://www.decathlon.in/p/8832420/jogflow-190-1-women-s-running-shoes-white-purple`. SKU `8832420` belongs to the Women's Jogflow 190.1 product in Decathlon's canonical catalog, creating a slug/canonical conflict notice that was previously unsurfaced.
   - `parseJsonLd()` also previously extracted only `item.image[0]` instead of all gallery images.
3. **Marketplace Anti-Bot & Embedded State Blind Spots:**
   - Amazon's compact ~3.8 KB anti-bot JS challenge interstitial (`<html class="a-no-js">...<title dir="ltr">Amazon.in</title>`) bypassed prior `length < 200` / literal CAPTCHA checks, causing silent `UNAVAILABLE` states instead of honest `BLOCKED` provenance.
   - `parseEmbeddedState()` ignored Myntra's `window.__myx` (`pdpData`) hydration payload, and Croma's placeholder JSON-LD (`"name": "undefined"`) was not guarded.
4. **Duplicate Review Forwarding & Conflated Count Accounting:**
   - `InvestigationWorkspacePage.tsx` forwarded `LIVE_SCRAPED` preview reviews from `/api/v1/investigate/url` into `/api/v1/investigate/pipeline`, while `investigation_orchestrator.ts` re-scraped the URL and `review_retriever.ts` appended both arrays (inflating `reviews_retrieved` from `40` to `80` and `reviews_quarantined` from `6` to `46`).
   - `investigation_orchestrator.ts` also copied `input.reviews` onto `extractedData.reviews` before calling `reviewRetrieverService.retrieveAndValidateReviews({ extractedData, inputReviews: input.reviews })`, double-counting any client-submitted `reviews`.
   - Star rating counts (`4,760 ratings`) were previously conflated with `reviews_discovered` / `published_review_count` without separating written review counts.
5. **Multilingual Devanagari / Hindi & Sentence-Boundary Bugs:**
   - Unicode normalization in `review_retriever.ts` (`computeReviewHash`) and `review_nlp_engine.ts` (`cleanNorm`) used `/[^\p{L}\p{N}]/gu`, stripping Unicode combining/spacing marks `\p{M}` (Devanagari vowel matras such as `ी` in `नकली` -> `नकल` or `नहीं` -> `नह`), breaking Devanagari hashing and counterfeit detection, while `/\b(...)\b/` word boundaries failed to match Devanagari tokens (`\W`).
   - Multi-sentence reviews (`"not good. not good anduncomfortable"`) leaked English `'not'` from the second sentence into the post-negation lookahead of `'not good'` in the first sentence, flipping `"not good"` via litotes (`Math.abs(val) * 0.5`) to a false `POSITIVE` badge.
   - Footwear category aspects lacked `delivery_packaging` (`Delivery & Packaging`) and `customer_service` (`Customer Service & Returns`).
6. **MuRIL Neural Head Status & UI Mislabeling:**
   - `models/muril_onnx/muril_multitask_absa_int8.onnx` initializes cleanly, but its classification heads remain untrained (~0.25 uniform baseline). Frontend labels misleadingly displayed `"RoBERTa"` and hardcoded fallback themes (`+0.78`, `85%`), while 6-column summary cards truncated labels (`DECATHLON_PUBLIC_RE...`, `SERVER_FETCH_BLOCKE...`).

---

## 2. Files Modified (`git status -s` on `fix/unified-intelligence-engine`)

*(Note: `backend/src/middleware/errorHandler.ts` and `backend/tests/hardening.test.ts` retain the earlier local DB/auth error-handling repair; Phase 2A changes are listed below.)*

- `backend/src/modules/investigate/marketplace_adapters/adapter_interface.ts` — Added separated review accounting fields (`written_reviews_count`, `reviews_discovered_count`, `review_retrieval_status`, `review_retrieval_provenance`, `review_retrieval_note`), `canonical_url`, `slug_identity_conflict`, and variant provenance (`variant_id`, `variant_label`, `product_model`).
- `backend/src/modules/investigate/url_retriever.ts` — Added `fetchDecathlonPublicReviews()` with HTTP `206` pagination (`range=0-19`, `20-39`), HTML tag stripping, and `DECATHLON_PUBLIC_REVIEWS_API_V4` provenance; added canonical URL & `slug_identity_conflict` detection; parsed full JSON-LD `images[]`; guarded Croma `'undefined'`; added Amazon anti-bot JS interstitial detection; added Myntra `window.__myx` (`pdpData`) extraction; preserved `_27M-vq` & `X5LH0c` Flipkart DOM selectors alongside `_2wzgFH` / `EPCmJX`.
- `backend/src/modules/investigate/review_retriever.ts` — Preserved Unicode `\p{M}` marks in `computeReviewHash()`; skipped re-adding echoed `LIVE_SCRAPED` client payload duplicates already fetched by `urlRetrieverService`; separated `published_ratings_count` vs `published_written_reviews_count` vs `reviews_discovered`; forwarded `variant_id`, `variant_label`, and honest `BLOCKED` / `PARTIAL` / `NO_REVIEWS_FOUND` status & provenance.
- `backend/src/modules/investigate/review_nlp_engine.ts` — Exposed `analysis_method: 'DETERMINISTIC_LEXICON_ABSA_V2_1'` and explicit `neural_model_status` reporting MuRIL heads inactive; fixed sentence-boundary isolation (`[.!?|।\n]+`) and restricted post-negation lookahead to Hindi/Hinglish post-negations (`nhi`, `nahi`, `mat`, `नहीं`, `न`, `मत`); preserved `\p{M}` in `cleanNorm` and Unicode-safe counterfeit/neutral regexes (`नकली`, `धोखा`, `फर्जी`, `बर्बाद`); merged `review_title` + `review_text`; added `Delivery & Packaging` and `Customer Service & Returns` to Footwear aspects.
- `backend/src/modules/investigate/investigation_orchestrator.ts` — Removed duplicate `input.reviews` assignment onto `extractedData.reviews`; prioritized `MANUAL_USER_IMPORT` items at the front of `sample_reviews`; enforced `reviews_analyzed_count <= unique_validated_reviews <= reviews_retrieved`; surfaced `slug_identity_conflict`, `canonical_url`, `analysis_method`, and `neural_model_status`.
- `backend/src/modules/ingest/ingest.service.ts` — Prevented placeholder titles from overwriting extracted titles and forwarded separated review counts / provenance.
- `extension/adapters/decathlon.js` — Added modern SvelteKit `#reviews` DOM extraction selectors with deduplication alongside BazaarVoice selectors.
- `frontend/src/services/investigateService.ts` — Updated `ProductIntelligenceReport` TypeScript interfaces for separated review metrics, `slug_identity_conflict`, `canonical_url`, `analysis_method`, and `neural_model_status`.
- `frontend/src/features/investigation/InvestigationDetailPage.tsx` — Replaced misleading `"RoBERTa"` branding and fake fallbacks (`+0.78`, `85%`); rendered 3x2 unwrapped accounting cards (`Listing Rating`, `Written Listed`, `Retrieved`, `Unique Valid`, `Analyzed`, `NLP Engine`), `slug_identity_conflict` banner, `Manual User Import` expansion from `Paste Reviews` / header button, real retrieved sample review cards, honest `BLOCKED` / `PARTIAL` callouts, and `useEffect` reset of local `overrideReport` when `investigationId` changes.
- `backend/tests/real_review_extraction_provenance.test.ts` — Expanded to 13 tests covering Unicode Devanagari deduplication, count ordering invariant, rating-vs-written-review separation, Myntra `__myx`, `"not good. not good anduncomfortable"` sentence isolation, and Hindi `नकली` counterfeit detection.

---

## 3. Live End-to-End Verification Results

### A. Decathlon India Live Listing (`https://www.decathlon.in/p/8832420/men-running-shoes-jogflow-190-1-navy-blue`)

- **Canonical Resolution & Identity Conflict (`inv_8ccc23f47d7a4c55`):**
  - Resolved title: `"Women Running Grip Foam Cushion Shoes, Jogflow 190.1 - White/Purple"` (`DECATHLON`, `₹2499`)
  - Canonical URL: `https://www.decathlon.in/p/8832420/jogflow-190-1-women-s-running-shoes-white-purple`
  - Explicitly surfaced `slug_identity_conflict` notice explaining URL slug vs SKU `8832420` canonical identity.
- **Separated Counts & Provenance:**
  - Listing Rating: `★ 4.7 / 5` (`4,760` ratings)
  - Written Reviews Reported by Decathlon API: `4,775` (`reviews_discovered: 4775`)
  - Retrieved: `40` (via `DECATHLON_PUBLIC_REVIEWS_API_V4`, 2 pages `0-19` and `20-39`)
  - Unique Validated / Eligible: `34` (`Quarantined: 6` duplicates)
  - Analyzed: `34` (`reviews_analyzed <= unique_validated_reviews <= reviews_retrieved` satisfied)
  - NLP Engine: `DETERMINISTIC_LEXICON_ABSA_V2_1` (`MuRIL heads inactive`)
- **Measured NLP Outputs (`34` real reviews):**
  - Overall Sentiment Score: `+0.48` | Satisfaction Index: `74%`
  - Sentiment Distribution: `Positive: 71%`, `Neutral: 20%`, `Negative: 9%`, `Mixed: 0%`
  - Active Footwear Aspects (`9` populated):
    - Comfort & Cushioning (`71%`, 11 mentions)
    - Fit & Sizing (`60%`, 4 mentions)
    - Material Quality (`56%`, 9 mentions)
    - Durability & Longevity (`70%`, 2 mentions)
    - Design & Appearance (`55%`, 3 mentions)
    - Value for Money (`69%`, 36 mentions)
    - Brand Authenticity (`3%`, 1 mention)
    - Delivery & Packaging (`36%`, 3 mentions)
    - Customer Service & Returns (`3%`, 1 mention)
- **Redacted Real Decathlon Review Examples (Live Browser + Snapshot):**
  - `"I like these shoes so much"` (Rating `5`)
  - `"Size delivered small"` (Rating `1`)
  - `"Must buy in this range"` (Rating `5`)
  - `"not good"` / `"not good anduncomfortable"` (Rating `2`, Author `RAJOO`) -> correctly classified **`CONCERN`** in UI after sentence-boundary post-negation fix.

### B. Hindi Manual User Import on Decathlon Report (`inv_cae1f01deb124c88`)

- Submitted 2 Devanagari reviews via the in-page `Manual User Import` UI:
  1. `जूते बहुत आरामदायक हैं और सोल भी मजबूत है।` -> rendered at top as `★★★★★` **`POSITIVE`** (`Verified Buyer`)
  2. `सोल 2 हफ्ते में खराब हो गया, पैसा बर्बाद और नकली लग रहा है।` -> rendered at top as `★` **`CONCERN`** (`Verified Buyer`)
- Updated metrics (`HTTP 200`): `Retrieved: 42`, `Unique Valid: 36` (`Quarantined: 6`), `Analyzed: 36`, Satisfaction `73%` (`+0.45`), and Dimension 3 (`Listing Authenticity`) counterfeit alert count incremented cleanly from `1` to **`2`**.

### C. Blocked Marketplace Handling (`https://www.amazon.in/dp/B0CS5Z3T4M`, `inv_3cde7bea31144754`)

- `/api/v1/investigate/url` returned `retrieval_blocked: true`; UI rendered `"Marketplace Anti-Bot Protection Active"`.
- Full pipeline returned `Status: BLOCKED` (`SERVER_FETCH_BLOCKED`), `Retrieved: 0`, `Discovered: 0`, `Analyzed: 0`, zero fabricated reviews, `"Zero-Penalty Guarantee Active (0 Score Deduction)"`, and unwrapped labels across all 6 cards (`0` HTTP >= 400 errors).

---

## 4. Test & Build Results (Observed After Final Edit)

| Suite / Command | Outcome | Observed Result |
|---|---|---|
| `npm --prefix backend run build` (`tsc`) | PASS | Exit code `0` |
| `npm --prefix frontend test` (`vitest run`) | PASS | `8` test files, `34/34` tests passed |
| `npm --prefix frontend run build` (`tsc -b && vite build`) | PASS | Exit code `0` (`dist/` built in `7.99s`) |
| `npx --prefix backend tsx --test backend/tests/real_review_extraction_provenance.test.ts` | PASS | `13/13` tests passed |
| `npx --prefix backend tsx backend/tests/review_nlp_benchmark_eval.test.ts` | PASS | `24/24` (`100.00%` accuracy / precision / recall / F1 across EN `8/8`, HI `6/6`, Hinglish `10/10`) |
| `npx --prefix backend tsx backend/tests/live_nlp_acceptance.test.ts` | PASS | Exit code `0` (counterfeit alert `नकली` & multi-aspect EN/HI/Hinglish verified) |
| `npx --prefix backend tsx backend/tests/ingest_adapters.test.ts` | PASS | Exit code `0` (`100%` across Amazon, Flipkart, Myntra fixtures) |
| `npx --prefix backend tsx backend/tests/ingest_api.test.ts` | PASS | Exit code `0` (4 integration tests passed) |
| `npx --prefix backend tsx backend/tests/milestone_4_1_neural_nlp.test.ts` | PASS | `18/18` assertions passed (MuRIL ONNX + deterministic fallback verified) |
| `npx --prefix backend tsx backend/tests/milestone_4_2_vision_embedding.test.ts` | PASS | `21/21` assertions passed (CLIP ViT-B/32 INT8 + fallback verified) |
| `npx --prefix backend tsx backend/tests/milestone_4_2_remediation_e2e.test.ts` | PARTIAL / TIMED OUT AT EXIT | Earlier run printed `52/52` assertions passed before an open DB pool kept the script alive; not re-completed cleanly to exit `0` |
| `npx --prefix backend tsx backend/tests/milestone_4_3_ocr_integration.test.ts` | FAIL (`OCR_TIMEOUT`) | `neural_ocr_service.ts` 1-image default timeout (`20,500 ms`) expired before cold Python RapidOCR finished (direct CLI run of `src/ocr/packaging_ocr_service.py` on `8901052034598_ingredients_en.jpg` succeeded in `26,478 ms`, extracting 6 statutory fields) |
| `npx --prefix backend tsx backend/tests/milestone_4_4_reliability_security.test.ts` | FAIL (`TIMEOUT`) | Sections 1–2 SSRF/bomb/stall assertions passed (31 checks), Section 3 `inspectPackaging` failed at `Admission status must be EXECUTED (got TIMEOUT)` under the same Python OCR startup latency |

---

## 5. Remaining Blockers & Next Phase (`Phase 2B: Computer Vision`)

1. **OCR CPU Cold-Start Latency (`26.5s` vs `20.5s` 1-image timeout):** Unchanged `neural_ocr_service.ts` default timeout (`12000 + boundedCandidates * 8500`) triggers `OCR_TIMEOUT` on busy local CPU when spawning `.venv\Scripts\python.exe` + importing RapidOCR cold. (Not modified during Phase 2A since M4.3/M4.4 contracts were out of scope.)
2. **MuRIL Supervised Classification Heads:** Untrained (`~0.25` uniform); kept inactive (`active_in_production: false`) with deterministic multilingual ABSA (`DETERMINISTIC_LEXICON_ABSA_V2_1`) active.
3. **Computer Vision Bugs Ready for Phase 2B (Not Modified Yet):**
   - `investigation_orchestrator.ts` copies nearest-neighbor `best_matching_reference.brand` (`"Guava"`) into `predicted_brand` even when verdict is `VISUAL_SIMILARITY_ONLY`.
   - `investigation_orchestrator.ts` populates `reference_image_url` with `bestRef.source_authority` (`"OFFICIAL_CATALOG_ASSET"`) instead of a valid image URL.
