# TrustSphere Trust Score Audit & Recalibration Report

**Date:** 2026-12-02  
**Branch:** `fix/unified-intelligence-engine`  
**Modules Audited:**
- [`backend/src/modules/investigate/decoupled_trust_engine.ts`](backend/src/modules/investigate/decoupled_trust_engine.ts)
- [`backend/src/modules/investigate/review_nlp_engine.ts`](backend/src/modules/investigate/review_nlp_engine.ts)
- [`backend/tests/trust_score_audit.test.ts`](backend/tests/trust_score_audit.test.ts)

---

## 1. Root Cause Analysis: Why Strong Listings Scored 52–60/100 (`HIGH_RISK`)

Before recalibration, strong genuine listings such as Decathlon Jogflow 190.1 (`8832420`) with a 4.7★ catalog rating across ~4,777 ratings, verified ₹2,499 / ₹3,399 pricing, and verified brand seller received `~52/100 HIGH_OBSERVED_RISK`. Tracing the end-to-end math across `review_nlp_engine.ts` and `decoupled_trust_engine.ts` isolated four compounding distortion bugs:

1. **Single-Complaint High-Risk Aspect Explosion (`review_nlp_engine.ts`)**
   - `aspect.defect_risk_level` previously escalated to `'HIGH'` on small absolute complaint counts (`negative_count >= 1` for safety/counterfeit/damage or `>= 2` when sample size was 34+).
   - In `decoupled_trust_engine.ts`, any single aspect marked `'HIGH'` clamped `product_quality.score = Math.min(qualityScore, 38)`.
   - On a 34-review real pool with 31 positive reviews and 1–2 sizing/glue complaints, the entire `product_quality` dimension collapsed below `38`, triggering the Non-Masking Invariant cap (`<= 52`).
   - **Fix (`review_nlp_engine.ts`):** `defect_risk_level = 'HIGH'` now requires **recurring prevalence** (`isRecurringHighRisk`), factoring complaint ratio (`negative_count / mentions` and `negative_count / eligibleReviews`) alongside absolute count (`>= 2` serious complaints or `>= 15–20%` defect density), preventing a single isolated complaint in a large verified review pool from masquerading as systemic failure.

2. **Singleton Manipulation & Dissonance Escalation (`review_nlp_engine.ts`)**
   - `manipulated_reviews.detected` previously triggered when `duplicates.size >= 2` or `dissonantReviews.length >= 1` regardless of sample size (`N = 34`+). One casual `"Good product"` match or one mistyped 5★ rating with a minor shipping complaint docked `-18` points on `listing_authenticity`.
   - **Fix (`review_nlp_engine.ts`):** `isManipulated` now evaluates proportional prevalence (`dupeRatio`, `dissonantRatio`) alongside minimum count thresholds, distinguishing organic isolated noise from coordinated astroturfing.

3. **Singleton Counterfeit Penalty Collapse (`decoupled_trust_engine.ts`)**
   - When `N = 34` eligible reviews contained 1 isolated mention of a generic keyword like `"duplicate"` (`< 3%`), `evaluateListingAuthenticity` unconditionally applied `-30` points (`85 - 30 - 18 = 37 < 40`), firing `non_masking_applied = true` and hard-capping the entire product at `<= 52`.
   - **Fix (`decoupled_trust_engine.ts`):** Isolated single-mention alerts in large samples (`analyzedTotal >= 10 && counterfeitCount <= 1`) still record a risk warning and deduct `-8` points rather than `-30`, reserving `-30` + Non-Masking caps for corroborated/repeated counterfeit signals (`>= 2` complaints or smaller concentrated samples).

4. **Review Delta Scoring Cliff (`decoupled_trust_engine.ts`)**
   - `reviewDelta` jumped abruptly from `+14` at `quality >= 80` down to `+4` at `quality = 79` (`10`-point cliff).
   - **Fix (`decoupled_trust_engine.ts`):** Added a smooth proportional tier (`>= 82 -> +14`, `72..81 -> +10`, `58..71 -> +4`) plus graded high-defect penalties without non-linear cliffs.

---

## 2. Transparent Additive Weighting & Invariants

`DecoupledTrustEngine` computes every final score strictly by an auditable additive identity (`mathematical_identity_verified === true`):

$$\text{Score} = \text{clamp}_{[0, 100]}\!\Big(50 + \Delta_{\text{pricing}} + \Delta_{\text{seller}} + \Delta_{\text{reviews}} + \Delta_{\text{platform}} + \Delta_{\text{vision}} + \Delta_{\text{ocr}} + \Delta_{\text{nonMasking}} + \Delta_{\text{sparse}}\Big)$$

| Modality / Guardrail | Contribution Range | Core Invariant |
|---|---|---|
| Baseline | `50` | Neutral starting prior |
| Pricing / Listing Authenticity ($\Delta_{\text{pricing}}$) | `-22` to `+14` (or `0` if `UNASSESSED`) | Commercial discount corridor (`<= 50%`) rewarded; `> 80%` off or price conflict penalized |
| Seller Reliability ($\Delta_{\text{seller}}$) | `-16` to `+12` (or `0` if `UNASSESSED`) | Official flagship / high-rating marketplace seller rewarded; unknown seller stays `UNASSESSED` (`0` delta) |
| Review & Product Quality ($\Delta_{\text{reviews}}$) | `-20` to `+14` (or `0` if `UNASSESSED`) | Zero-penalty when `0` reviews; proportional satisfaction & defect density when assessed |
| Website / Platform Legitimacy ($\Delta_{\text{platform}}$) | `0` to `+8` | Verified TLS + known domain Tier-1 (`+8`) or known retailer/brand (`+4..+8`) |
| Computer Vision ($\Delta_{\text{vision}}$) | `0` or `+4` (or negative on anomaly) | Mode B & CLIP category match stay `0` (neutral); exact spec match `>= 90%` gives `+4` |
| Packaging / OCR ($\Delta_{\text{ocr}}$) | `0` or `+4` (or negative on mismatch) | Statutory Legal Metrology corroboration required for positive contribution |
| Non-Masking Guardrail | Capped `<= 52` (`-penalty`) | Severe recurring defects / corroborated counterfeit cannot be masked by brand reputation |
| Sparse Evidence Guardrail | Up to `-12`, recommendation restricted | Missing modalities prevent `PROCEED_CONFIDENTLY` and cap confidence |

---

## 3. Verified 8 Controlled Audit Scenarios (`backend/tests/trust_score_audit.test.ts`)

Command: `npx tsx --test backend/tests/trust_score_audit.test.ts` — **1/1 suite passed (0 failures)**

| # | Scenario | Final Score | Risk Level | Recommendation | Deltas (`P / S / R / Pl / V / O`) | Non-Mask / Sparse |
|---|---|---|---|---|---|---|
| 1 | Excellent product (12 distinct 5★ reviews, verified price & flagship seller) | **98 / 100** | `MINIMAL_RISK` | `PROCEED_CONFIDENTLY` | `+14 / +12 / +14 / +8 / 0 / 0` | `0 / 0` |
| 2 | Good product + few isolated negative reviews (13 distinct 5★ + 2 minor neg) | **90 / 100** | `MINIMAL_RISK` | `PROCEED_CONFIDENTLY` | `+6 / +12 / +14 / +8 / 0 / 0` | `0 / 0` |
| 3 | Mixed product feedback (6 mixed reviews, third-party seller) | **70 / 100** | `MODERATE_RISK` | `PROCEED_WITH_CAUTION` | `+14 / +6 / -8 / +8 / 0 / 0` | `0 / 0` |
| 4 | Poor product (recurring serious complaints & fake alerts) | **22 / 100** | `CRITICAL_RISK` | `DO_NOT_RECOMMEND` | `-22 / +6 / -20 / +8 / 0 / 0` | `0 / 0` |
| 5 | Unknown seller (verified product & reviews, unassessed seller) | **83 / 100** | `MINIMAL_RISK` | `PROCEED_WITH_CAUTION` | `+14 / 0 / +14 / +8 / 0 / 0` | `0 / -3` |
| 6 | Verified brand seller (Nike Official Store) | **94 / 100** | `MINIMAL_RISK` | `PROCEED_CONFIDENTLY` | `+14 / +12 / +14 / +4 / 0 / 0` | `0 / 0` |
| 7 | Suspicious price inconsistency (`CONFLICTING_SOURCES`) + unknown seller | **28 / 100** | `HIGH_OBSERVED_RISK` | `INVESTIGATE_FURTHER` | `-22 / 0 / -8 / +8 / 0 / 0` | `0 / 0` |
| 8 | Insufficient evidence (price blocked, unknown seller, 0 reviews) | **49 / 100** | `HIGH_OBSERVED_RISK` | `INSUFFICIENT_EVIDENCE` | `0 / 0 / 0 / +8 / 0 / 0` | `0 / -9` |

---

## 4. Live Production Pipeline Before vs. After (Decathlon `8832420`)

Observed during `backend/tests/phase_2b_cv_repair.test.ts` on `https://www.decathlon.in/p/8832420/men-running-shoes-jogflow-190-1-navy-blue`:

| Metric | Before Audit | After Audit |
|---|---|---|
| Product Extraction | `₹2,499` / MRP `₹3,399`, `VERIFIED` | `₹2,499` / MRP `₹3,399`, `VERIFIED` |
| Customer Reviews | `4,777` ratings discovered, `40` retrieved (`34` eligible, `6` quarantined) | `4,777` ratings discovered, `40` retrieved (`34` eligible, `6` quarantined) |
| Overall Trust Score | `52 / 100` (distorted by singleton defect & manipulation penalties) | **`94 / 100`** |
| Risk Tier | `HIGH_OBSERVED_RISK` | **`LOW` (`MINIMAL_RISK`)** |
| Recommendation | `INVESTIGATE_FURTHER` | **`PROCEED_CONFIDENTLY`** |
| Non-Masking / Sparse Guard | `true / false` | **`false / false`** |

And on a genuinely evidence-starved blocked listing (`Sonata Act Analog Black Dial Watch - 77083PP01` via Amazon anti-bot block, observed in the same run):
- **Score:** `53 / 100` | **Risk:** `HIGH` | **Recommendation:** `INSUFFICIENT_EVIDENCE` | **Sparse Guard:** `true`.

---

## 5. Regression Verification Results

- `backend/tests/trust_score_audit.test.ts`: **1 / 1 passed**
- `backend/tests/decoupled_trust_engine.test.ts`: **24 / 24 passed**
- `backend/tests/dynamic_trust_scoring_and_extraction.test.ts`: **18 / 18 passed**
- `backend/tests/trust_score_integrity_regression.test.ts`: **11 / 11 passed**
- `backend/tests/phase_2b_cv_repair.test.ts`: **5 / 5 passed**
- `backend/tests/live_nlp_acceptance.test.ts`: **passed (exit 0)**
- `backend/tests/verify_evidence_scenarios.ts`: **passed (exit 0)**
- `backend/tests/independent_model_validation.ts`: **9 / 12 adversarial checks passed, NLP macro-F1 86.13%, 90.00% accuracy (exit 0)**
- `backend/tests/sonata_e2e_acceptance.test.ts`: **26 / 27 passed** (1 pre-existing label string mismatch: test asserts `'Design & Aesthetics'` while Watches ABSA emits `'Dial & Aesthetics'`; all 13 trust-scoring assertions in Steps 3–4 passed).
