# TrustSphere — Milestone 4.4 Live & Local Acceptance Test Report

**Status:** **LOCAL E2E & ADVERSARIAL FIXTURE VERIFIED · LIVE VERCEL PREVIEW BLOCKED AT STOP GATE**  
**Branch:** `fix/unified-intelligence-engine`  
**Base Commit (`HEAD`):** `fdfb5c913a955d7f1b383e7b851e13eeee1d7a0a`  
**Preview Deployment URL / Remote SHA / PR URL:** *Not executed — halted cleanly per Section 4 & Section 8 Stop Conditions*

---

## 1. Environment Separation (Strict Boundary Disclosure)

| Environment | Tested Status | Scope Verified | Notes / Blocking Conditions |
| :--- | :---: | :--- | :--- |
| **Local Workspace (Node + Python ONNX + Local HTTP Fixture)** | **TESTED & PASSED** | M4.1–M4.4 unit, integration, adversarial SSRF, local URL-to-OCR E2E, concurrent burst (`8` simultaneous requests), `tsc` & Vite builds | Ephemeral loopback HTTP fixture server (`127.0.0.1`) used in [`milestone_4_4_reliability_security.test.ts`](backend/tests/milestone_4_4_reliability_security.test.ts); local MySQL `127.0.0.1:3306` offline (`ECONNREFUSED` handled gracefully with persistence deferred) |
| **Isolated Vercel + Render + TiDB Preview** | **BLOCKED AT STOP GATE** | Not deployed / not tested live | `vercel.json` + `api/proxy.js` proxies `/api/*` to a single shared Render backend (`render.yaml` → `ai-marketplace-backend` + production TiDB `DB_PORT=4000`, `rootDir: backend` Node-only runtime); `gh auth status` & `vercel whoami` are logged out |
| **Production (`main` / Vercel Prod / Render Prod)** | **UNTOUCHED** | Zero changes / zero writes | Strict adherence to no-prod-mutation and no-auto-merge rules |

---

## 2. Local URL-to-Packaging Acceptance Matrix

| Scenario | Test Mechanism | Verified Outcome |
| :--- | :--- | :--- |
| **Supported URL → Redirect → Gallery → Classifier → RapidOCR** | Local HTTP fixture (`/redirect-valid`, `/pkg-dup.jpg`, `/neg.jpg`) via `prepareUrlCandidatesDetailed` → `inspectPackaging` | `contract_version: 4.4.0-ocr-v1`, `admission_status: EXECUTED`, watch dial `neg.jpg` skipped OCR (`ocr_executed_count=1`), duplicate hash deduplicated (`deduplicated=1`), extracted `₹40.00` MRP with 64-char `source_image_sha256` & `source_image_url` |
| **SSRF Attack Vectors (IPv4/IPv6/Metadata/Redirect/Scheme/Port)** | [`milestone_4_4_reliability_security.test.ts`](backend/tests/milestone_4_4_reliability_security.test.ts) Sections 1–2 | Blocked `127.0.0.1` (default), `10.x`, `172.16.x`, `192.168.x`, `169.254.169.254`, `100.64.x`, `::1`, `fc00::1`, `fe80::1`, `::ffff:127.0.0.1`, `file://`, `:22`, and `302 -> 169.254.169.254` redirect |
| **MIME Spoofing, Decompression Bomb & Stream Stall** | Local fixtures `/fake-jpg-html`, `/bad-mime`, `/bomb.png` (`20000x20000`), `/oversized.jpg` (`15MB`), `/slow-stall` | All rejected cleanly before Python spawn (`INVALID_IMAGE_FORMAT`, `DECOMPRESSION_BOMB_OR_OVERSIZED`, `COMPRESSED_PAYLOAD_TOO_LARGE`, `FETCH_READ_IDLE_TIMEOUT`); Python classifier also verified rejecting `20000x20000` bomb bytes (`IMAGE_DOWNLOAD_FAILED`) |
| **Ambiguous MRP, Truncated FSSAI, Conflicting Dates** | `StatutoryLabelExtractor` real + unit regressions (M4.3 Test 8, Test 10, M4.4 Section 4) | Ambiguous `₹145.00 / ₹160.00` → `AMBIGUOUS_MULTIPLE_CANDIDATES` (`normalized_value: null`); truncated 12-digit FSSAI & reversed `mfg > expiry` preserved raw candidates under `EXTRACTED_UNVERIFIED_FORMAT` |
| **Missing Packaging Image & Zero-Penalty Invariant** | M4.3 Test 3 + Test 6 Orchestrator E2E (`Sonata watch` + `Tata Tea Agni`) | `NO_PACKAGING_IMAGE` skips OCR with `zero_penalty_applied: true`, `counterfeit_probability: null`, trust score unaffected (`0` deduction) |
| **Timeout, Busy Pool & Model-Unavailable Degraded States** | M4.3 Test 5 + M4.4 Section 5 + 8-request concurrent burst | Forced failure → `OCR_FAILED`; pool saturation → immediate `OCR_BUSY` (`12–19 ms`) & bounded `TIMEOUT` (`~4,000 ms`), all keeping `zero_penalty_applied: true` and `counterfeit_probability: null` |

---

## 3. Exact Stop-Condition Evidence Preventing Remote Push & Live Preview Tests

Per Section 4 & Section 8 of the M4.4 authorization:
1. **Shared Production Backend / DB Risk:** [vercel.json](vercel.json) only deploys `frontend/dist` and routes `/api/(.*)` through [api/proxy.js](api/proxy.js) to `BACKEND_HOST`. [render.yaml](render.yaml) configures a single Render Free web service (`ai-marketplace-backend`, `rootDir: backend` Node-only without bundled Python ONNX runtime) connected to TiDB (`DB_PORT=4000`). No isolated staging Render backend + staging TiDB database exists under the current ₹0 setup, so preview API/scanner testing would either hit production TiDB or run old backend code without M4.4 endpoints/SSRF guards.
2. **CLI Authentication Missing:** `gh auth status` reports not logged in; `npx vercel whoami` reports `> Logged out.`; `vercel-plugin` MCP server is awaiting user sign-in.

**Live Browser Preview Tests (10 Scanner/UI Workflows):** *Deferred pending isolated preview backend decision and Vercel/GitHub authentication.*
