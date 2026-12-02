# TrustSphere Editorial UI/UX Redesign Report

**Date:** 2026-12-02  
**Branch:** `fix/unified-intelligence-engine`  
**Design System:** Light, Soft, Warm Editorial Palette (Pinterest / Minimal Notion Aesthetic)

---

## 1. Visual Identity & Design System (`#F8F4EE` Warm Editorial Theme)

Replaced legacy dark (`#0B0D14`) and heavy plum/indigo (`#16131F`, `#F8EDF2`, `#6B2D5C`, `#6A63E0`) styling globally with a warm linen-and-paper design token system across:
- [`frontend/index.html`](frontend/index.html)
- [`frontend/src/styles/tokens.css`](frontend/src/styles/tokens.css)
- [`frontend/src/styles/index.css`](frontend/src/styles/index.css)
- [`frontend/tailwind.config.js`](frontend/tailwind.config.js)

### Core Palette & Typography
- **Page Background:** `#F8F4EE` (warm cream) with subtle blush (`#EADDE0`) & sage (`#DCE3D8`) ambient radial washes.
- **Secondary Container:** `#F1E8DD` (oatmeal beige) | **Elevated Stone:** `#F7F0E9`.
- **Card Surfaces:** `#FFFCF8` (warm ivory paper) framed by crisp `#E8DED3` hairline borders and `#E8DCD0` dividers.
- **Typography:** Editorial serif headings (`Cormorant Garamond`, `Instrument Serif`) paired with `Plus Jakarta Sans` / `Inter` body text and `JetBrains Mono` tabular figures (`#39322D` primary headings, `#51463E` body text, `#82776E` secondary captions).
- **Muted Semantic Palette:**
  - Safe / Verified: Sage Forest (`#35543E` ink / `#DCE3D8` fill / `#5B7D65` accent)
  - Caution / Moderate: Warm Ochre (`#7F531D` ink / `#F5E9D3` fill / `#B88641` accent)
  - High Risk / Critical: Muted Terracotta (`#8E3D31` ink / `#F4DFDB` fill / `#B65D4F` accent)
  - Sparse / Neutral: Warm Taupe (`#51463E` ink / `#EFE7DF` fill / `#B8A99A` accent)

---

## 2. Compact Analytics-Rich Dashboard ([`DashboardPage.tsx`](frontend/src/features/dashboard/DashboardPage.tsx))

Redesigned into a compact 12-column editorial bento grid grounded 100% in real database records and live `/api/v1/health` checks (zero fabricated historical points):
- **4 Interactive KPI Cards:** Total Investigations (`totalCount`), Products Analysed (`uniqueProductsCount` + safe count), Average Trust Score (`avgTrustScore` / 100), High-Risk & Sparse count (`flaggedCount`) — each clickable to filter the live scan log.
- **Recharts Visualizations:**
  - **Investigation Activity** (`AreaChart`): trailing 7-day real scan counts stacked across Verified Safe, Caution, and High Risk.
  - **Trust Score Distribution** (`BarChart`): live counts bucketed across `80–100`, `65–79`, `50–64`, `0–49`.
  - **Verdict Breakdown** (`PieChart`): interactive donut with center hover counter.
- **Marketplace & Category Mix:** Computed strictly from persisted scan metadata.
- **AI Service Availability Card:** Wired to [`backend/src/routes/health.ts`](backend/src/routes/health.ts) (`ai_services`), displaying DB connectivity alongside honest runtime status for Review NLP (`Lexicon ABSA`), Vision (`CLIP ViT-B/32 INT8`), Packaging OCR (`RapidOCR`), and MuRIL Classifier Heads (`Untrained (Disabled)`).
- **Immediate SPA Cache Invalidation:** [`InvestigationWorkspacePage.tsx`](frontend/src/features/investigation/InvestigationWorkspacePage.tsx) invalidates `['dashboard-investigations']` on scan completion and removes the duplicate frontend DB write (since `investigationOrchestrator.orchestrate()` already persists the report cleanly).

---

## 3. Consolidated Unified Investigation Report ([`InvestigationDetailPage.tsx`](frontend/src/features/investigation/InvestigationDetailPage.tsx))

Eliminated excessive scroll sprawl while preserving full analytical transparency:
- **User View (Default Consumer Experience):**
  - Clean Header Card (product image, title, brand pill, marketplace badge, observed price & MRP, animated `TrustScoreDial`, confidence interval, and separated analyzed-review pill).
  - Honest blocked/anti-bot banner & suitability fallback ([`buying_suitability_service.ts`](backend/src/modules/investigate/buying_suitability_service.ts): blocked/sparse listings now report `'Insufficient Evidence — Manual Verification Advised'` instead of `'Strong Buying Option'`).
  - **6 Compact Intelligence Cards** (`1. Product Quality`, `2. Seller Reliability`, `3. Pricing Credibility`, `4. Review Intelligence`, `5. Computer Vision`, `6. Packaging / OCR`) + **Final Recommendation Strip** (`Recommended` / `Use caution` / `High risk` / `Insufficient evidence`) + optional expandable signal cards & `"Inspect Forensic Report →"` shortcut.
- **Technical View (`Technical View (Forensic Report)`):**
  - Sticky horizontal section jump-navigation (`Overview`, `Seller`, `Pricing`, `Visual Analysis`, `Reviews`, `OCR & Ref CV`, `Technical Evidence`).
  - Full Recharts sentiment charts, `PriceCorridorChart`, `ScoreContributionPanel`, separated rating/review provenance counts, CV reference comparison (`predicted_brand` strictly isolated from `matched_reference_brand`), and RapidOCR statutory field tables.

---

## 4. Navigation & Multi-Viewport Responsive Fixes Verified Live

During multi-viewport live browser testing across Desktop (`1440×900`), Laptop (`1280×800`), Tablet (`768×1024`), and Mobile (`390×844`):
- **Drawer State Bug Fixed (`MobileDrawer.tsx` & `AppLayout.tsx`):** Added `prevPathRef` in [`MobileDrawer.tsx`](frontend/src/app/layouts/MobileDrawer.tsx) and stabilized `handleCloseDrawer` via `useCallback` in [`AppLayout.tsx`](frontend/src/app/layouts/AppLayout.tsx) so the navigation drawer opens cleanly without auto-closing on callback re-render.
- **Tablet & Mobile Layout Alignment (`Sidebar.tsx`, `TopNavbar.tsx`):** Desktop sidebar displays at `lg:` (`>= 1024px`) while hamburger + drawer activate `< lg`, preventing TopNavbar clipping at `768px`. Hero flex containers gained `min-w-0` + word wrapping so `390px` mobile views wrap with `scrollShiftX = 0`.
- **CV Similarity Formatting Fixed (`InvestigationDetailPage.tsx`):** Corrected similarity percentage formatting (`simScore > 1 ? Math.round(simScore) : Math.round(simScore * 100)`) so `82` renders as `82% sim` instead of `8200% sim`.
