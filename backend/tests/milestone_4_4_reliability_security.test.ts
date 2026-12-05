/**
 * Milestone 4.4 — OCR Evidence Reliability, SSRF Security, Concurrency & URL-to-Packaging E2E Tests
 *
 * Strictly zero arbitrary internal network calls; adversarial SSRF & malformed-payload
 * tests run exclusively against an ephemeral in-process loopback HTTP fixture server.
 */

import fs from 'fs';
import http from 'http';
import path from 'path';
import { execFileSync } from 'child_process';
import {
  mlWorkerAdmission,
  MLWorkerAdmissionController,
} from '../src/modules/investigate/ml_worker_admission';
import {
  isBlockedIpAddress,
  inspectImageBufferHeader,
  safeFetchSingleImage,
} from '../src/modules/investigate/ssrf_image_fetcher';
import {
  evaluateListingPackagingConflicts,
  neuralOcrService,
  PackagingCandidateInput,
} from '../src/modules/investigate/neural_ocr_service';

const PROJECT_ROOT = path.resolve(__dirname, '../..');
const PYTHON_EXE = path.join(PROJECT_ROOT, '.venv/Scripts/python.exe');
const SAMPLE_PKG_IMG = path.join(PROJECT_ROOT, 'data/ocr_benchmark_images/8901052034598_ingredients_en.jpg');
const SAMPLE_NEG_IMG = path.join(PROJECT_ROOT, 'data/reference_catalog_images/tag_heuer_cau1116_ba0858.jpg');

let passed = 0;
let total = 0;

function assert(cond: boolean, msg: string) {
  total += 1;
  if (!cond) {
    console.error(`[FAIL] ${msg}`);
    process.exit(1);
  }
  passed += 1;
  console.log(`[PASS] ${msg}`);
}

function buildMinimalPngHeaderBuffer(width: number, height: number): Buffer {
  const buf = Buffer.alloc(32, 0);
  buf[0] = 0x89;
  buf[1] = 0x50;
  buf[2] = 0x4e;
  buf[3] = 0x47;
  buf[4] = 0x0d;
  buf[5] = 0x0a;
  buf[6] = 0x1a;
  buf[7] = 0x0a;
  buf.writeUInt32BE(13, 8);
  buf.write('IHDR', 12, 'ascii');
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  buf[24] = 8;
  buf[25] = 2;
  return buf;
}

async function startFixtureServer(): Promise<{ server: http.Server; baseUrl: string }> {
  const realPkgBytes = fs.readFileSync(SAMPLE_PKG_IMG);
  const realNegBytes = fs.readFileSync(SAMPLE_NEG_IMG);
  const bombPng = buildMinimalPngHeaderBuffer(20000, 20000);

  const server = http.createServer((req, res) => {
    const urlPath = req.url || '/';
    if (urlPath === '/pkg.jpg' || urlPath === '/pkg-dup.jpg') {
      res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': realPkgBytes.length });
      res.end(realPkgBytes);
    } else if (urlPath === '/neg.jpg') {
      res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': realNegBytes.length });
      res.end(realNegBytes);
    } else if (urlPath === '/redirect-ssrf') {
      res.writeHead(302, { Location: 'http://169.254.169.254/latest/meta-data/' });
      res.end();
    } else if (urlPath === '/redirect-valid') {
      res.writeHead(302, { Location: '/pkg.jpg' });
      res.end();
    } else if (urlPath === '/fake-jpg-html') {
      const html = Buffer.from('<!doctype html><html><body>not an image</body></html>');
      res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': html.length });
      res.end(html);
    } else if (urlPath === '/bad-mime') {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end('<html>plain</html>');
    } else if (urlPath === '/bomb.png') {
      res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': bombPng.length });
      res.end(bombPng);
    } else if (urlPath === '/oversized.jpg') {
      res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': 15 * 1024 * 1024 });
      res.end(Buffer.alloc(1024));
    } else if (urlPath === '/slow-stall') {
      res.writeHead(200, { 'Content-Type': 'image/jpeg' });
      res.write(Buffer.from([0xff, 0xd8, 0xff, 0xe0]));
      // Intentionally stall stream without calling res.end()
    } else {
      res.writeHead(404);
      res.end('Not Found');
    }
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as { port: number };
  return { server, baseUrl: `http://127.0.0.1:${addr.port}` };
}

async function runMilestone44Tests() {
  console.log('=============================================================================');
  console.log('MILESTONE 4.4 — RELIABILITY, SSRF SECURITY, CALIBRATION & CONCURRENCY TESTS');
  console.log('=============================================================================');

  // -------------------------------------------------------------------------
  // 1. SSRF IPv4 / IPv6 / Reserved IP & Port / Scheme Guards
  // -------------------------------------------------------------------------
  console.log('\n--- SECTION 1: SSRF IPv4/IPv6 CIDR & Scheme/Port Validation ---');
  for (const blockedIp of [
    '127.0.0.1',
    '10.20.30.40',
    '172.16.0.1',
    '172.31.255.254',
    '192.168.1.100',
    '169.254.169.254',
    '100.64.0.5',
    '0.0.0.0',
    '224.0.0.1',
    '::1',
    'fc00::1',
    'fd12:3456::1',
    'fe80::1',
    '::ffff:127.0.0.1',
    '::ffff:169.254.169.254',
  ]) {
    assert(isBlockedIpAddress(blockedIp) === true, `Must block restricted IP ${blockedIp}`);
  }
  assert(isBlockedIpAddress('8.8.8.8') === false, 'Must permit public IPv4 8.8.8.8');
  assert(isBlockedIpAddress('2606:4700:4700::1111') === false, 'Must permit public IPv6 2606:4700:4700::1111');

  const schemeRes = await safeFetchSingleImage('file:///etc/passwd');
  assert(!schemeRes.ok && schemeRes.ssrfBlocked === true && String(schemeRes.failureReason).startsWith('DISALLOWED_SCHEME'), `Must reject file:// scheme (${schemeRes.failureReason})`);

  const portRes = await safeFetchSingleImage('https://example.com:22/image.jpg');
  assert(!portRes.ok && portRes.ssrfBlocked === true && String(portRes.failureReason).startsWith('DISALLOWED_PORT'), `Must reject non-HTTP port :22 (${portRes.failureReason})`);

  const metaRes = await safeFetchSingleImage('http://169.254.169.254/latest/meta-data/');
  assert(!metaRes.ok && metaRes.ssrfBlocked === true && String(metaRes.failureReason).startsWith('SSRF_BLOCKED_PRIVATE_IP'), `Must block cloud metadata 169.254.169.254 (${metaRes.failureReason})`);

  const loopDefaultRes = await safeFetchSingleImage('http://127.0.0.1/secret.jpg');
  assert(!loopDefaultRes.ok && loopDefaultRes.ssrfBlocked === true, 'Must block loopback by default when test fixture flag is off');

  // -------------------------------------------------------------------------
  // 2. Adversarial Local HTTP Fixture Tests (Redirects, Spoofing, Bomb, Stall, Dedup)
  // -------------------------------------------------------------------------
  console.log('\n--- SECTION 2: Adversarial HTTP Fixtures (Redirect SSRF, MIME Spoof, Bomb, Stall) ---');
  const { server, baseUrl } = await startFixtureServer();
  try {
    const redirSsrf = await safeFetchSingleImage(`${baseUrl}/redirect-ssrf`, { allowTestLoopbackFixtures: true });
    assert(!redirSsrf.ok && String(redirSsrf.failureReason).startsWith('SSRF_BLOCKED_PRIVATE_IP'), `Redirect to metadata IP must be blocked (${redirSsrf.failureReason})`);

    const htmlSpoof = await safeFetchSingleImage(`${baseUrl}/fake-jpg-html`, { allowTestLoopbackFixtures: true });
    assert(!htmlSpoof.ok && String(htmlSpoof.failureReason).includes('TEXT_OR_MARKUP_DISGUISED'), `HTML disguised as image/jpeg must be rejected (${htmlSpoof.failureReason})`);

    const badMime = await safeFetchSingleImage(`${baseUrl}/bad-mime`, { allowTestLoopbackFixtures: true });
    assert(!badMime.ok && String(badMime.failureReason).includes('MIME_text/html'), `Disallowed Content-Type must be rejected (${badMime.failureReason})`);

    const bombRes = await safeFetchSingleImage(`${baseUrl}/bomb.png`, { allowTestLoopbackFixtures: true });
    assert(!bombRes.ok && String(bombRes.failureReason).includes('DECOMPRESSION_BOMB_OR_OVERSIZED'), `20000x20000 PNG bomb must be blocked (${bombRes.failureReason})`);

    const overRes = await safeFetchSingleImage(`${baseUrl}/oversized.jpg`, { allowTestLoopbackFixtures: true });
    assert(!overRes.ok && String(overRes.failureReason).includes('COMPRESSED_PAYLOAD_TOO_LARGE'), `>10MB Content-Length must be rejected (${overRes.failureReason})`);

    const stallRes = await safeFetchSingleImage(`${baseUrl}/slow-stall`, {
      allowTestLoopbackFixtures: true,
      readIdleTimeoutMs: 250,
      totalTimeoutMs: 600,
    });
    assert(!stallRes.ok && String(stallRes.failureReason).includes('TIMEOUT'), `Stalled stream must fail via timeout (${stallRes.failureReason})`);

    const magicCheck = inspectImageBufferHeader(Buffer.from('{"fake":true}'));
    assert(magicCheck.valid === false, 'JSON payload must fail image magic-byte check');

    // URL-to-Packaging E2E through fixture server: valid redirect + duplicate URL + negative control
    console.log('\n--- SECTION 3: Fixture URL-to-Packaging E2E & SHA-256 Deduplication ---');
    const seenHashes = new Set<string>();
    const { candidates, fetch_metrics } = await neuralOcrService.prepareUrlCandidatesDetailed(
      [
        `${baseUrl}/redirect-valid`,
        `${baseUrl}/pkg-dup.jpg`, // exact same SHA-256 -> deduplicated before Python
        `${baseUrl}/neg.jpg`,
      ],
      'MARKETPLACE_GALLERY',
      5,
      { allowTestLoopbackFixtures: true, existingHashes: seenHashes }
    );
    assert(fetch_metrics.attempted === 3 && fetch_metrics.deduplicated === 1, `Batch fetch must deduplicate identical hash (dedup=${fetch_metrics.deduplicated})`);
    assert(candidates.length === 2, `Deduplicated payload list must only forward 2 unique images to Python (got ${candidates.length})`);

    const e2eRes = await neuralOcrService.inspectPackaging(candidates, { category: 'food', engine: 'rapidocr' });
    assert(e2eRes.contract_version === '4.4.0-ocr-v1', `Contract version must be 4.4.0-ocr-v1 (got ${e2eRes.contract_version})`);
    assert(e2eRes.admission_status === 'EXECUTED', `Admission status must be EXECUTED (got ${e2eRes.admission_status})`);
    assert(e2eRes.packaging_identification_status === 'PACKAGING_IMAGE_FOUND', 'E2E URL pipeline must identify packaging image');
    assert(e2eRes.ocr_executed_count === 1, `Watch negative control must skip OCR leaving 1 executed (got ${e2eRes.ocr_executed_count})`);
    assert(e2eRes.fields.mrp?.normalized_value === '₹40.00', `URL E2E must extract ₹40.00 MRP (got ${e2eRes.fields.mrp?.normalized_value})`);
    assert(typeof e2eRes.fields.mrp?.source_image_sha256 === 'string' && e2eRes.fields.mrp.source_image_sha256.length === 64, 'Field must carry source SHA-256');
    assert(
      e2eRes.fields.mrp?.source_image_url === `${baseUrl}/redirect-valid` ||
      e2eRes.fields.mrp?.source_image_url === `${baseUrl}/pkg-dup.jpg`,
      `Winning field must retain source_image_url lineage (got ${e2eRes.fields.mrp?.source_image_url})`
    );
    assert(typeof e2eRes.worker_rss_mb === 'number' && e2eRes.worker_rss_mb > 0 && e2eRes.worker_rss_mb < 450, `Worker RSS must be measured cleanly under 450MB (got ${e2eRes.worker_rss_mb} MB)`);
    assert(e2eRes.calibration_metadata?.calibrated === false, 'Calibration metadata must explicitly keep calibrated=false');
    assert(e2eRes.zero_penalty_applied === true && e2eRes.counterfeit_probability === null, 'Zero penalty & null counterfeit prob must remain intact');

    // Also verify Python decompression-bomb rejection directly inside PackagingImageClassifier
    const pyBombOut = execFileSync(PYTHON_EXE, [
      '-c',
      `
import json, base64
from src.ocr.packaging_classifier import PackagingImageClassifier
buf = bytearray(32)
buf[0:8] = b'\\x89PNG\\r\\n\\x1a\\n'
buf[8:16] = (13).to_bytes(4, 'big') + b'IHDR'
buf[16:24] = (20000).to_bytes(4, 'big') + (20000).to_bytes(4, 'big')
clf = PackagingImageClassifier()
res = clf.classify_bytes(bytes(buf), image_source='TEST')
print(json.dumps({"status": res.classification_status, "reason": res.provenance.failure_reason}))
      `.trim(),
    ], { cwd: PROJECT_ROOT, encoding: 'utf-8' });
    const parsedBomb = JSON.parse(pyBombOut);
    assert(parsedBomb.status === 'IMAGE_DOWNLOAD_FAILED', `Python classifier must reject decompression bomb (${parsedBomb.status})`);

    // -------------------------------------------------------------------------
    // 4. Statutory Field Validation & Listing vs Packaging Conflict Semantics
    // -------------------------------------------------------------------------
    console.log('\n--- SECTION 4: Field Validation (FSSAI Truncation, Chronological Dates, Conflicts) ---');
    const pyValOut = execFileSync(PYTHON_EXE, [
      '-c',
      `
import json
from src.ocr.statutory_label_extractor import StatutoryLabelExtractor
t_fssai = StatutoryLabelExtractor.extract("Lic. No. 100140310012\\nMRP ₹50.00\\nNET WT 100g", category="food")
t_dates = StatutoryLabelExtractor.extract("MFG DATE: 20/08/2026\\nUSE BY: 10/01/2025\\nMRP ₹40.00", category="food")
t_incomp = StatutoryLabelExtractor.extract("MFG: 08/2024\\nMRP ₹40.00", category="food")
print(json.dumps({"fssai": t_fssai["fields"]["licence_registrations"], "dates_mfg": t_dates["fields"]["mfg_or_pkd_date"], "dates_exp": t_dates["fields"]["expiry_or_best_before"], "incomp": t_incomp["fields"]["mfg_or_pkd_date"]}))
      `.trim(),
    ], { cwd: PROJECT_ROOT, encoding: 'utf-8' });
    const parsedVal = JSON.parse(pyValOut);
    assert(parsedVal.fssai.validation_status === 'EXTRACTED_UNVERIFIED_FORMAT' && parsedVal.fssai.normalized_value === null, 'Truncated 12-digit FSSAI must not pass as validated 14-digit licence');
    assert(Array.isArray(parsedVal.fssai.candidate_values) && parsedVal.fssai.candidate_values[0].includes('100140310012'), 'Truncated FSSAI candidate must still be preserved in candidate_values');
    assert(parsedVal.dates_mfg.validation_status === 'EXTRACTED_UNVERIFIED_FORMAT' && (parsedVal.dates_mfg.validation_notes || []).includes('CHRONOLOGICAL_CONFLICT_MFG_AFTER_EXPIRY'), 'Conflicting mfg > expiry dates must flag CHRONOLOGICAL_CONFLICT_MFG_AFTER_EXPIRY');
    assert(Array.isArray(parsedVal.dates_mfg.candidate_values) && parsedVal.dates_mfg.candidate_values.length === 2, 'Conflicting dates must preserve both raw date candidates');
    assert(parsedVal.incomp.validation_status === 'EXTRACTED_UNVERIFIED_FORMAT' && (parsedVal.incomp.validation_notes || []).includes('INCOMPLETE_DATE_DAY_MISSING'), 'Month/year only date must preserve unverified status with note');

    const conflictObj = evaluateListingPackagingConflicts({
      title: 'Aashirvaad Select Atta 500 g',
      brand: 'Aashirvaad',
      listingMrp: 60,
      observedPrice: 55,
      ocrResult: {
        ...e2eRes,
        timestamp: '2026-12-01T00:00:00Z',
        fields: {
          ...e2eRes.fields,
          mrp: { ...e2eRes.fields.mrp, normalized_value: '₹40.00', validation_status: 'EXTRACTED_AND_FORMAT_VALIDATED' },
          net_quantity: { ...e2eRes.fields.net_quantity, normalized_value: '200 g', validation_status: 'EXTRACTED_AND_FORMAT_VALIDATED' },
          manufacturer: { ...e2eRes.fields.manufacturer, normalized_value: 'ITC Limited', validation_status: 'EXTRACTED_AND_FORMAT_VALIDATED' },
          expiry_or_best_before: {
            ...(e2eRes.fields.expiry_or_best_before || e2eRes.fields.mrp),
            field_name: 'expiry_or_best_before',
            normalized_value: '10/01/2025',
            validation_status: 'EXTRACTED_AND_FORMAT_VALIDATED',
          },
        },
      },
      referenceTimestampIso: '2026-12-01T00:00:00Z',
    });
    assert(conflictObj.mrp_status === 'MISMATCH_LOWER_PACK_MRP' && conflictObj.observed_price_exceeds_printed_mrp === true, 'Must detect lower printed pack MRP & selling price exceeding pack MRP');
    assert(conflictObj.net_quantity_status === 'MISMATCH', 'Must detect unit-normalized net quantity discrepancy (500g vs 200g)');
    assert(conflictObj.brand_relation_status === 'MARKETER_ENTITY_PRESENT_UNVERIFIED', 'Must distinguish third-party/corporate manufacturer conservatively without fraud inference');
    assert(conflictObj.expiry_status === 'EXPIRED_ON_PACK_DATE', 'Must flag expired package date relative to capture timestamp');

    // -------------------------------------------------------------------------
    // 5. Bounded Concurrency Admission & Degraded State Handling (BUSY / TIMEOUT)
    // -------------------------------------------------------------------------
    console.log('\n--- SECTION 5: Concurrency Admission Control (BUSY / TIMEOUT) & Real Burst ---');
    const localPool = new MLWorkerAdmissionController();
    localPool.configure({ maxConcurrent: 1, maxQueueDepth: 2, maxQueueWaitMs: 120 });

    const lease1 = await localPool.acquire('OCR');
    const pWait1 = localPool.acquire('OCR'); // queued slot 1 -> will time out at 120ms
    const pWait2 = localPool.acquire('CLIP'); // queued slot 2 -> will time out at 120ms
    const pBusy = localPool.acquire('MURIL').catch((e) => e); // exceeds maxQueueDepth=2 -> immediate BUSY
    const busyErr = await pBusy;
    assert(busyErr && busyErr.code === 'BUSY', `4th concurrent caller must immediately receive BUSY (got ${busyErr?.code})`);

    const [t1Err, t2Err] = await Promise.all([pWait1.catch((e) => e), pWait2.catch((e) => e)]);
    assert(t1Err?.code === 'TIMEOUT' && t2Err?.code === 'TIMEOUT', 'Waiters exceeding queue budget must emit explicit TIMEOUT');
    lease1.release();

    // Verify NeuralOCRService admission gate produces BUSY degraded fallback without crashing
    mlWorkerAdmission.configure({ maxConcurrent: 1, maxQueueDepth: 0, maxQueueWaitMs: 200 });
    const blocker = await mlWorkerAdmission.acquire('CLIP');
    const busyOcr = await neuralOcrService.inspectPackaging([{ image_path: SAMPLE_PKG_IMG, image_source: 'LOCAL_FILE' }]);
    blocker.release();
    mlWorkerAdmission.configure({ maxConcurrent: 1, maxQueueDepth: 2, maxQueueWaitMs: 4000 });
    assert(busyOcr.admission_status === 'BUSY' && busyOcr.compliance_status === 'OCR_BUSY', `Busy worker pool must return OCR_BUSY fallback (got ${busyOcr.compliance_status})`);
    assert(busyOcr.zero_penalty_applied === true && busyOcr.counterfeit_probability === null, 'BUSY fallback must enforce zero-penalty invariant');

    // Concurrent real OCR burst (4 requests, queue depth=2 -> measures completion, BUSY rate, queue wait, latency percentiles)
    const burstCands: PackagingCandidateInput[][] = Array.from({ length: 4 }, () => [
      { image_path: SAMPLE_NEG_IMG, image_source: 'LOCAL_FILE' },
    ]);
    const burstStart = Date.now();
    const burstOutcomes = await Promise.all(
      burstCands.map(async (cands) => {
        const s0 = Date.now();
        const r = await neuralOcrService.inspectPackaging(cands, { category: 'watches', engine: 'rapidocr' });
        return {
          elapsed_ms: Date.now() - s0,
          admission: r.admission_status,
          wait_ms: r.worker_queue_wait_ms ?? 0,
          rss_mb: r.worker_rss_mb ?? null,
        };
      })
    );
    const totalBurstMs = Date.now() - burstStart;
    console.log('Concurrent Burst Telemetry (4 simultaneous requests):', { totalBurstMs, burstOutcomes });
    assert(burstOutcomes.some((b) => b.admission === 'BUSY'), 'Burst > queueDepth must shed excess load cleanly via BUSY');
    assert(burstOutcomes.some((b) => b.admission === 'EXECUTED'), 'At least one queued burst request must execute cleanly');

    // -------------------------------------------------------------------------
    // 6. Confidence Calibration Module Unit Verification
    // -------------------------------------------------------------------------
    console.log('\n--- SECTION 6: Platt vs Isotonic Calibration Module Verification ---');
    const pyCalOut = execFileSync(PYTHON_EXE, [
      '-c',
      `
import json
from pathlib import Path
from src.ocr.confidence_calibrator import PlattCalibrator, IsotonicCalibrator, expected_calibration_error, brier_score, group_kfold_indices

confs = [0.95, 0.92, 0.88, 0.60, 0.55, 0.45, 0.90, 0.30, 0.85, 0.40]
y =     [1,    1,    0,    1,    0,    0,    1,    0,    1,    0]
hp =    [1,    1,    1,    1,    1,    0,    1,    0,    1,    0]
groups = ["g1","g1","g2","g2","g3","g3","g4","g4","g5","g5"]
folds = group_kfold_indices(groups, 5)
p = PlattCalibrator().fit(confs, y, hp).predict_proba(confs, hp).tolist()
iso = IsotonicCalibrator().fit(confs, y).predict_proba(confs).tolist()
ece_r, _ = expected_calibration_error(y, confs, 5)
cal_file = Path("data/ocr_calibration_feasibility_results.json")
cal_gate = json.loads(cal_file.read_text(encoding="utf-8"))["promotion_decision"] if cal_file.exists() else None
print(json.dumps({"folds": len(folds), "ece_raw": round(ece_r, 4), "brier_platt": round(brier_score(y, p), 4), "brier_iso": round(brier_score(y, iso), 4), "gate": cal_gate}))
      `.trim(),
    ], { cwd: PROJECT_ROOT, encoding: 'utf-8' });
    const parsedCal = JSON.parse(pyCalOut);
    assert(parsedCal.folds === 5, 'GroupKFold must generate 5 distinct product-grouped folds');
    assert(parsedCal.brier_platt >= 0 && parsedCal.brier_iso >= 0, 'Platt & Isotonic calibrators must produce valid Brier scores');
    if (parsedCal.gate) {
      assert(parsedCal.gate.confidence_calibrated === false, 'Feasibility study (<200 fields) must keep confidence_calibrated=false');
    }

    console.log('\n=============================================================================');
    console.log(`ALL MILESTONE 4.4 TESTS PASSED: ${passed}/${total} assertions verified!`);
    console.log('=============================================================================');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    neuralOcrService.shutdownWorker();
  }
}

runMilestone44Tests()
  .catch((err) => {
    console.error('[FATAL M4.4 TEST ERROR]', err);
    process.exitCode = 1;
  });
