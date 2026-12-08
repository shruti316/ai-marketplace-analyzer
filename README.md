# TrustSphere — AI-Based Marketplace Trust Intelligence Platform

[![CI & Verification](https://github.com/shruti316/ai-marketplace-analyzer/actions/workflows/ci.yml/badge.svg)](https://github.com/shruti316/ai-marketplace-analyzer/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-7A5448.svg)](LICENSE)
![React](https://img.shields.io/badge/Frontend-React%2018%20%2B%20Vite%206-39322D)
![Express](https://img.shields.io/badge/Backend-Express%205%20%2B%20TypeScript-5B7D65)
![Python ML](https://img.shields.io/badge/ML%20%26%20CV-Python%203.11%20%2B%20ONNX-82776E)

TrustSphere is an evidence-driven product trust, listing verification, and multimodal marketplace intelligence platform tailored for Indian e-commerce (`amazon.in`, `flipkart.com`, `myntra.com`, brand stores) and international catalogs (`amazon.com`, `walmart.com`, `bestbuy.com`).

- **Live Web App (Vercel):** [https://ai-marketplace-analyzer.vercel.app/](https://ai-marketplace-analyzer.vercel.app/)
- **ML Inference Space (Hugging Face ZeroGPU):** [https://06remontada06-trustphere-ml.hf.space/](https://06remontada06-trustphere-ml.hf.space/)
- **Full Technical Reference:** [docs/PROJECT_DOCUMENTATION.md](docs/PROJECT_DOCUMENTATION.md)

---

## 1. Key Features

- **Decoupled Multi-Dimension Trust Scoring**: Computes independent scores for *Price Anomaly*, *Seller Reliability*, *Review NLP Sentiment*, and *Platform Security & Legal*, alongside neutral diagnostic signals for *Computer Vision* and *Packaging OCR*.
- **Non-Masking & Zero-Penalty Invariants**: Brand/platform reputation never masks acute price or review anomalies, and missing/unassessed modalities (`0` reviews, unuploaded packaging photos, blocked buyer photos) contribute `±0` trust penalty and remain explicitly marked `UNASSESSED` or neutral.
- **Computer Vision & Perceptual Hashing (`src/cv/`)**:
  - OpenCV quality gate (Laplacian variance blur scoring, glare/white-background estimation, CIELAB $\Delta E$ colour difference, GrabCut foreground segmentation, EXIF normalization).
  - 64-bit `dHash` & SHA-256 deduplication for **Listing Product Photos vs. Buyer Review Photos** (`Consistent`, `Minor Differences`, `Visual Mismatch`, `Insufficient Evidence`).
  - Quantized `CLIP ViT-B/32` INT8 ONNX visual-text alignment (`512`-d L2-normalized embeddings) and ResNet-18 feature similarity benchmarks.
  - Barcode & QR detection (`src/cv/barcode_reader.py`) with CLAHE contrast enhancement, quiet-zone padding, and EAN-13 checksum validation.
- **Dual-Script Packaging OCR (`src/ocr/`)**:
  - RapidOCR ONNX (`en_PP-OCRv5` + `devanagari_rec_v5`, with Windows WinRT OCR fallback) extracts Brand, Product Name, Model/SKU, MRP, Net Quantity, Batch/Lot, Mfg/Expiry Dates, Manufacturer, Packer/Importer, and FSSAI/AYUSH registrations.
  - Interactive bounding-box overlay and strict `Listing / URL Declarations` vs `Packaging OCR` comparison with evidence gating so non-packaging gallery scans never fabricate missing label rows.
- **Multilingual Review ABSA (`review_nlp_engine.ts` / `src/nlp/`)**: Clause-level Aspect-Based Sentiment Analysis covering English, Hindi, and Hinglish idioms with defect isolation (authenticity complaints, broken seals, wrong item alerts).
- **Multi-Product Multimodal Comparison (`/comparisons`)**: Side-by-side comparison of 2–5 marketplace or brand-site URLs across price corridor alignment, seller intelligence, review NLP, computer vision quality/consistency, and specifications, visualized with `MultiProductRadarChart` and `PriceCorridorChart`.
- **Evidence-Grounded AI Assistant & Vision Lab (`/vision-lab`)**: Interactive workbench for testing CV blur/glare/barcode/OCR gates and asking evidence-grounded questions about stored investigations.
- **Manifest V3 Browser Extension (`extension/`)**: Captures live DOM metadata, review text, and customer review photographs directly from Amazon India, Flipkart, and Myntra in the user's browser session.

---

## 2. System Architecture

```mermaid
flowchart TB
    Shopper((Shopper / Analyst))

    subgraph Client["Client Surfaces"]
        WebApp["Web App (React 18 + Vite 6)"]
        Extension["Chrome Extension (Manifest V3)"]
        CompareLab["Comparison & Vision Lab Views"]
        WebApp --> CompareLab
    end

    subgraph EdgeAPI["Edge Proxy & Backend Orchestration"]
        Proxy["Vercel Serverless Proxy (/api/*)"]
        Express["Express 5 API Gateway (Render)"]
        Ingest["Listing Ingest & SSRF Guard"]
        Orchestrator["Investigation Orchestrator"]
        Proxy --> Express
        Express --> Ingest
        Express --> Orchestrator
        Ingest --> Orchestrator
    end

    subgraph Signals["Trust & Multimodal Signal Engines"]
        Trust5D["Decoupled 5D Trust Engine"]
        NLP["Multilingual ABSA Review NLP"]
        Pricing["Seller & Price Corridor Analytics"]
        VisionOCR["CLIP ViT-B/32 INT8 + OpenCV + RapidOCR"]
    end

    subgraph DataML["Persistence & ML Research Pipeline"]
        DB[("TiDB Cloud / MySQL 8.0")]
        Registry[("ONNX & Joblib Model Artifacts")]
        Pipeline["Offline Curation & Calibration (src/)"]
    end

    Shopper --> WebApp
    Shopper --> Extension
    WebApp --> Proxy
    Extension --> Express

    Orchestrator --> Trust5D
    Orchestrator --> NLP
    Orchestrator --> Pricing
    Orchestrator --> VisionOCR
    Orchestrator --> DB
    Pipeline --> Registry
    Registry --> VisionOCR
```

### Monorepo Boundaries: Production Runtime vs. ML Research

| Layer | Paths | Purpose |
| :--- | :--- | :--- |
| **Production Frontend & Edge** | `frontend/`, `api/`, `extension/` | React 18 SPA on Vercel, same-origin proxy (`api/proxy.js`), and MV3 browser extension |
| **Production Backend Gateway** | `backend/` | Express 5 REST API, SSRF-hardened URL extractor, 5D trust engine, TiDB persistence |
| **Live Vision / OCR Workers** | `src/api/`, `src/cv/`, `src/ocr/`, `scripts/compare_photo_pairs.py` | FastAPI + ONNX CLIP + OpenCV + RapidOCR inference & HF ZeroGPU Space (`deploy/huggingface-space/`) |
| **Offline ML Research & Audits** | `src/data/`, `src/trust_engine/`, `src/evaluation/`, `models/`, `notebooks/`, `reports/` | Reproducible dataset curation, cross-validation benchmarks, ONNX quantization, and invariant reports |

> **Note on Epistemic Separation:** Computer Vision quality/similarity checks evaluate image clarity, perceptual uniqueness, and visual consistency (`±0 pts` trust penalty). Visual similarity alone never certifies a product as physically authentic or counterfeit (`counterfeit_probability = null`).

---

## 3. Technology Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | React 18, TypeScript, Vite 6, Tailwind CSS, Vitest, Testing Library |
| **API & Proxy** | Node.js 20, Express 5, TypeScript, Zod, JWT (`bcryptjs`), Vercel Serverless Proxy (`api/proxy.js`) |
| **Computer Vision & OCR** | Python 3.11, OpenCV (`cv2`), ONNX Runtime (`CLIP ViT-B/32` INT8), PyTorch (`ResNet-18`), RapidOCR ONNX (`en_PP-OCRv5`, `devanagari_rec_v5`), Pillow |
| **NLP & Tabular ML** | Clause-level ABSA Lexicon Engine, scikit-learn, joblib (`advanced_multimodal_gated_model_v1_1.joblib`), pandas, Parquet |
| **Database** | TiDB Cloud Serverless / MySQL 8.0 (`mysql2`) with versioned SQL migrations (`backend/database/migrations/`) |
| **Extension & Infra** | Chrome Manifest V3 (`extension/`), Vercel, Render Free Tier, Hugging Face ZeroGPU, GitHub Actions CI |

---

## 4. Repository Structure

```text
ai-based-marketplace-analyzer/
├── api/                         # Vercel Serverless same-origin proxy (api/proxy.js)
├── backend/                     # Express 5 + TypeScript API, trust engine & DB layer
│   ├── database/migrations/     # Versioned SQL migrations and runners
│   ├── src/modules/             # investigate, comparison, trust, auth, assistant, ingest
│   └── tests/                   # Vitest unit, integration, & contract suites
├── data/                        # Curated & Indian marketplace multimodal datasets & manifests/
├── deploy/huggingface-space/    # Gradio ML inference config (app.py) & sync_space.py bundler
├── docs/                        # Project architecture docs & model-cards/
├── extension/                   # Chrome Manifest V3 DOM + buyer-photo capture extension
├── frontend/                    # React 18 + Vite 6 + Tailwind SPA & Vitest tests
├── models/                      # ONNX CLIP ViT-B/32 INT8, RapidOCR weights, joblib artifacts
├── notebooks/                   # Exploratory EDA, cleaning, NLP, and CV notebooks
├── reports/                     # Curated ML readiness, V1.1 hardening, & dataset audit reports
├── scripts/                     # Training, calibration, ONNX export, and local dev orchestrator
├── src/                         # Python ML/CV/OCR packages (cv/, ocr/, nlp/, pricing/, trust_engine/)
├── tests/                       # Pytest ML, CV, OCR, invariance, and leakage suites
├── .env.example                 # Root reference environment template
├── Dockerfile                   # Python AI container definition
├── render.yaml                  # Render Free Node.js service Blueprint
└── vercel.json                  # Vercel SPA & /api rewrite config
```

---

## 5. Environment Variable Reference

Never commit `.env` files. Copy `.env.example`, `backend/.env.example`, and `frontend/.env.example` and populate placeholder values locally:

| File | Key Variables | Description |
| :--- | :--- | :--- |
| `backend/.env` | `PORT`, `NODE_ENV`, `JWT_SECRET`, `CORS_ALLOWED_ORIGINS` | Server port (`5000`), mode, signing secret (`>= 32` chars), allowed origins |
| `backend/.env` | `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `DB_SSL` | MySQL 8.0 / TiDB Cloud connection details |
| `backend/.env` | `MIGRATION_DB_USER`, `MIGRATION_DB_PASSWORD` | Dedicated least-privilege migration credentials (optional) |
| `backend/.env` | `HF_SPACE_ID`, `HF_SPACE_URL`, `HF_TOKEN` | Hugging Face ZeroGPU space target (`06Remontada06/trustphere-ml`) |
| `frontend/.env` | `VITE_API_BASE_URL`, `VITE_APP_ENV` | Local API URL (`http://127.0.0.1:5000`); omit in Vercel prod to use `/api/*` proxy |
| Vercel Env | `BACKEND_HOST` | Origin hostname of Render backend used by `api/proxy.js` |

---

## 6. Local Development Setup

### Prerequisites
- **Node.js 20+** and **npm 10+**
- **Python 3.11+** (recommended inside `.venv/` for CLIP ONNX, OpenCV, and RapidOCR workers)
- Access to a **MySQL 8.0 / TiDB** database

### Installation & Running Locally
```bash
# 1. Install Node workspace, backend, and frontend dependencies
npm install
npm --prefix backend install
npm --prefix frontend install

# 2. Create Python virtual environment & install ML/CV/OCR dependencies
python -m venv .venv
# Windows PowerShell: .\.venv\Scripts\Activate.ps1
# Linux/macOS: source .venv/bin/activate
pip install -r requirements.txt

# 3. Configure environment files (do NOT commit .env files)
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env

# 4. Run database migrations & start dev servers (Frontend :3000, Backend :5000)
npm --prefix backend run migrate
npm run dev
```

### Chrome Extension (Optional)
1. Open `chrome://extensions/`, enable **Developer mode**, and click **Load unpacked**.
2. Select `extension/` from this repository, open **Settings**, and configure your TrustSphere session token and API endpoint.

---

## 7. Testing & Verification

```bash
# Build & test Backend (TypeScript build + offline unit tests + full DB integration suite)
npm --prefix backend run build
npm --prefix backend run test:unit
# Full suite (requires local MySQL 8.0 / TiDB configured in backend/.env):
# npm --prefix backend run test

# Build & test Frontend (TypeScript/Vite build + Vitest)
npm --prefix frontend run build
npm --prefix frontend run test

# Run Python ML / CV / OCR tests (from activated .venv)
python -m pytest tests/ -q
```

---

## 8. Deployment Guide (Free-Tier Architecture)

1. **Frontend (Vercel):** Connects to the `main` branch via `vercel.json` (`outputDirectory: frontend/dist`). Configure `BACKEND_HOST` in Vercel Environment Variables so `/api/*` proxies seamlessly via `api/proxy.js` without third-party cookie or CORS issues.
2. **Backend (Render Free Tier):** Blueprint defined in `render.yaml` (`rootDir: backend`, `buildCommand: npm install --include=dev && npm run build`, `startCommand: npm run start`, `healthCheckPath: /live`). Set TiDB Cloud DB credentials, `JWT_SECRET`, `CORS_ALLOWED_ORIGINS`, and `HF_SPACE_URL` in Render Environment Variables.
3. **ML Space (Hugging Face ZeroGPU):** Run `python deploy/huggingface-space/sync_space.py --target <hf-space-repo>` to stage fresh `app.py`, `src/`, `models/`, and verified datasets for `06Remontada06/trustphere-ml`.

---

## 9. Known Limitations & Future Improvements

- **Anti-Bot Marketplace Throttling:** Live server-side fetches against Amazon, Flipkart, or Myntra can occasionally encounter captcha/403 blocks or omitted customer review images; the Manifest V3 Chrome Extension captures authenticated browser DOM directly when server-side fetches are restricted.
- **Quarantined Neural Classifier Heads:** Untrained `MuRIL` classifier heads are intentionally disabled until labeled fraud supervision expands; live ABSA currently relies on the audited multi-lingual lexicon engine.
- **Node-Only Cloud Host Constraints:** On Render's free Node runtime without local Python `.venv`, remote ML falls back to Hugging Face ZeroGPU (`inspectImage`) or honest deterministic header inspection (`±0 pts` penalty).
- **Future Work:** Dedicated worker queue for asynchronous batch scraping, expanded packaging barcode/FSSAI/BIS API verification, and fine-tuned supervised counterfeit classification once verified counterfeit training pairs are curated.
