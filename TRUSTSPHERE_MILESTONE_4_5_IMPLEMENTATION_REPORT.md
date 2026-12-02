# TrustSphere — Milestone 4.5 Implementation & Verification Report

**Branch:** `fix/unified-intelligence-engine`  
**Base Commit:** `6643f75`  
**Scope:** Targeted remediation for (1) Sticky Report Navigation Overlap, (2) AI Assistant Arbitrary Custom Q&A Grounding, and (3) Cross-Marketplace MRP vs. Selling-Price Corridors, Promotional Discount Calibration, & Sample-Size-Aware Rating/Review Discordance Weighting (plus prior Phases 1–3 intelligence and marketplace adapter repairs in the working tree).

---

## 1. Root Causes Identified & Resolved

### Issue 1 — Sticky Report Navigation Overlapping Content While Scrolling
- **Root Cause:** In `frontend/src/app/layouts/AppLayout.tsx`, `<TopNavbar />` sits *above* `<main className="flex-1 overflow-y-auto px-4 py-4 sm:px-6 w-full max-w-[1440px] mx-auto">`. Inside `<main>`, the technical navigation `<nav aria-label="Technical Report Sections">` in `frontend/src/features/investigation/InvestigationDetailPage.tsx` used `sticky top-20 z-10`, which floated 80px down inside the scrollport over report headings and cards while scrolled content passed both above and beneath it.
- **Fixes Applied:**
  - Replaced `sticky top-20 z-10` with a full-width opaque sticky wrapper `sticky -top-4 z-30 -mx-4 sm:-mx-6 px-4 sm:px-6 pt-2 pb-2 bg-[#F8F4EE]/98 backdrop-blur-md border-b border-[#E8DED3] shadow-[0_6px_18px_rgba(57,50,45,0.06)] no-print` (the `-top-4` offset exactly cancels `<main>`'s `py-4` 16px top padding so `stickyRect.top === mainRect.top`).
  - Added active section tracking (`activeTechSection` state + `IntersectionObserver` rooted at `<main>` + `aria-current="location"`), horizontal pill scrolling across mobile/tablet/desktop viewports, and preserved `scroll-mt-24` clearance on all 7 target anchors (`#tech-overview`, `#tech-seller`, `#tech-pricing`, `#tech-visual`, `#tech-reviews`, `#tech-ocr`, `#tech-evidence`).

### Issue 2 — AI Assistant Custom Question Answering Failure
- **Root Causes:**
  1. `InvestigationDetailPage.tsx` (`handleAskInPageAssistant`) omitted `investigation_id` and structured `report_context`, did not guard `isInPageLoading`, rendered answers inside a plain `<p>` without bullet/emphasis formatting, and caught network/API errors by substituting 4 generic hardcoded fallback strings.
  2. `AssistantDrawer.tsx` (`handleSend`) also omitted `investigation_id` and `report_context`, and used raw slice typewriter output that exposed `**` Markdown markers.
  3. Backend `backend/src/modules/investigate/investigate.schemas.ts` lacked `investigation_id` and `report_context`, and `backend/src/modules/investigate/investigate.service.ts` (`generateGroundedAssistantReply`) queried a non-existent `products` table, ignored `conversation_history`, and matched only 4 broad keyword branches before falling back to a generic greeting.
- **Fixes Applied:**
  - Added [assistant_grounding.ts](backend/src/modules/investigate/assistant_grounding.ts) (`buildGroundedEvidenceFromSnapshot`, `buildGroundedEvidenceFromSystemHistory`, `synthesizeGroundedAssistantReply`) synthesizing direct, evidence-grounded answers from real saved investigation snapshots, `report_context`, MySQL catalog/listing/price/trust tables (`canonical_products`, `marketplace_listings`, `price_history`, `platforms`, `trust_assessments`), and session system context across score ledger, seller, pricing/MRP corridors, ABSA review aspects, sample sizes, CLIP caveats, OCR disclosures, untrained MuRIL disclosures, missing-evidence gaps, and unverified attributes (without hallucination).
  - Updated `backend/src/modules/investigate/investigate.schemas.ts` (`assistantChatSchema`) and `backend/src/modules/investigate/investigate.service.ts` (`chatAssistant` + `generateGroundedAssistantReply`).
  - Updated `frontend/src/services/investigateService.ts` (`chatAssistant` optional `{ investigationId, reportContext }`), added `frontend/src/utils/assistantFormat.tsx` (`buildCompactReportContext`, `FormattedMarkdownText`), updated `InvestigationDetailPage.tsx` (in-flight lock, real error surfacing + Retry button, clean formatted answers + citation tags), and updated `AssistantDrawer.tsx`.

### Issue 3 — Price Corridor Separation, Promotional Discount Calibration & Sample-Size-Aware Discordance Weighting
- **Root Causes:**
  1. `backend/src/modules/investigate/decoupled_trust_engine.ts` deducted `-12` (`>=65%`) / `-22` (`>=80%`) / `-50` (`strict MAP`) mechanically from `listing_authenticity` without separating independent MRP corridor corroboration from promotional retail discounts.
  2. `backend/src/modules/investigate/competitor_discovery_service.ts` stripped size/variant tokens without hard variant rejection (`128GB` vs `256GB`, `Pack of 2`, `Pro` vs base), synthesized `rPrice * 1.35` when catalog MRP was absent, did not separate `mrp_corridor` from `selling_price_corridor` (`INSUFFICIENT_COMPARABLE_EVIDENCE`), and included the inspected listing at index `0` of `exact_product_offers`—causing `investigation_orchestrator.ts` to compare the listing price against *itself* and also fabricate `mrp * 0.65 / 0.75` corridors when no peers existed.
  3. `backend/src/modules/investigate/review_nlp_engine.ts` and `decoupled_trust_engine.ts` allowed 1–2 negative complaints inside a small sample on a `4.2★+` high-volume listing (`100+` ratings) to trigger `HIGH` defect risk -> `qualityScore <= 38` -> `< 40` Non-Masking collapse (`<= 46/100`), and flagged singleton intra-review dissonance globally.
- **Fixes Applied:**
  - Updated `backend/src/modules/investigate/competitor_discovery_service.ts`: added `extractVariantSignature`, hard variant conflict rejection (`capacity/size`, `pack count`, `tier modifiers`, `model codes`), `excluded_mismatches_count`, `exact_match_confidence`, separate `mrp_corridor` and `selling_price_corridor` computed solely from peer offers (`INSUFFICIENT_COMPARABLE_EVIDENCE` when empty), and removed synthetic `1.35x` MRP injection.
  - Updated `backend/src/modules/investigate/review_nlp_engine.ts` & `backend/src/modules/investigate/decoupled_trust_engine.ts`: promotional discounts `<= 80%` without peer contradiction or counterfeit/seller/domain corroboration stay in neutral/light-caution bands; verified MRP inflation vs peer MRP corridor (`> 1.35x`) and severe peer selling undercutting (`< 50%`) still trigger explicit flags and penalties; rating-review discordance and small-sample negative mentions are weighted proportionally to sample size and aggregate ratings count while keeping genuine recurring counterfeit/critical defects strictly enforced under the `< 40` Non-Masking cap (`<= 45`).
  - Updated `backend/src/modules/investigate/investigation_orchestrator.ts`: passes `sku_or_asin` to `discoverCompetitors`, computes `mrpReferenceMedian` and `sellingReferenceMedian` exclusively from peer corridors (`ESTABLISHED`), stops comparing `exact_product_offers[0]` to itself, and attaches `mrp_corridor` / `selling_price_corridor` / `exact_match_confidence` / `excluded_mismatches_count` to `section_7_price_comparison`.

---

## 2. Verification Results Observed

### Build & Unit / Integration Suites
- `npm --prefix backend run build` (`tsc`): **PASS (0 errors)**
- `npm --prefix frontend run build` (`tsc -b && vite build`): **PASS (0 errors, built in 9.49s)**
- `npm --prefix frontend test` (`vitest run`): **PASS — 10/10 test files, 40/40 tests passed** (including new `src/test/milestone_4_5_ui.test.tsx` 3/3 tests).
- `npx --prefix backend tsx backend/tests/milestone_4_5_remediation.test.ts`: **PASS — 27/27 assertions passed** (12/12 Issue 3 regression scenarios + 15/15 AI Assistant custom Q&A grounding scenarios).
- `npx --prefix backend tsx backend/tests/dynamic_trust_scoring_and_extraction.test.ts`: **PASS — 18/18 assertions passed**.
- `npx --prefix backend tsx backend/tests/price_extraction_discount_remediation.test.ts`: **PASS — 12/12 tests passed**.
- `npx --prefix backend tsx backend/tests/milestone_4_2_vision_embedding.test.ts`: **PASS — 21/21 assertions passed** (CLIP ViT-B/32 ONNX INT8 + fallback + circuit breaker).
- `npx --prefix backend tsx backend/tests/milestone_4_3_ocr_integration.test.ts`: **PASS** (RapidOCR ONNX CPU).
- `npx --prefix backend tsx backend/tests/milestone_4_4_reliability_security.test.ts`: **PASS — 59/59 assertions passed**.
- `npx --prefix backend tsx backend/tests/sonata_e2e_acceptance.test.ts`: **PASS — 27/27 passed**.
- `npx --prefix backend tsx backend/tests/investigate.test.ts`: **PASS (100%)**.
- `npx --prefix backend tsx backend/tests/investigations_persistence.test.ts`: **PASS — 6/6 lifecycle tests passed**.
- `npx --prefix backend tsx backend/tests/verify_login_lifecycle.ts`: **PASS — 6/6 checks passed** (`3,669` indexed products verified).
- **Known Environment / Pre-existing Non-M4.5 Failures Observed:**
  - `npx --prefix backend tsx backend/tests/milestone_4_1_neural_nlp.test.ts`: Failed assertion (`model_type === 'TRANSFORMER_MURIL_INT8'`) because Windows Application Control blocks `.venv\Lib\site-packages\torch\_C` (`ImportError: DLL load failed while importing _C: An Application Control policy has blocked this file`), engaging `DETERMINISTIC_LEXICON_V2` fallback as designed.
  - `npm --prefix backend test` (`tests/migration_runner.test.ts`): Stopped at pre-existing assertion (`Should discover exactly 2 migration file pairs`, actual `3`).

### Live Browser Acceptance (`http://localhost:3000/investigate/inv_c5aa693258804817`)
- **Desktop (`1280x800`) Technical View:** `mainTop = 70`, `stickyTop = 70`, `stickyBottom = 126` (`stickyRect.top === mainRect.top`, zero gap or peeking above bar); jumps to **Pricing** (`166.2`), **Reviews** (`166.1`), and **OCR & Ref CV** (`166.1`) all cleared `stickyBottom` (`126`) cleanly; midway scroll kept `stickyTop = 70` with charts masked beneath.
- **Mobile (`390x844`) Technical View:** `mainTop = 70`, `stickyTop = 70`, `stickyBottom = 131.6`, Reviews jump `166.3`, `bodyWidth = 390.4` (no page horizontal overflow).
- **AI Assistant (In-Page & Drawer):** Arbitrary custom questions (`"What does OCR say about batch number and why did it get this score?"`, `"Explain the price corridor and rating sample size"`) returned HTTP `200` via `trustsphere-grounded-synthesizer` (`evidence-grounded-m4.5`) with structured `<ul>`/`<li>` + `<strong>` formatting, score ledger math, `INSUFFICIENT_COMPARABLE_EVIDENCE` disclosure, and 0 failed network/console errors.
