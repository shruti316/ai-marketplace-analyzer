import { describe, it, after } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import {
  classifyCanonicalCategory,
  investigationOrchestrator,
  resolveVerifiedReferenceImageUrl,
} from '../src/modules/investigate/investigation_orchestrator';
import { neuralVisionService } from '../src/modules/investigate/neural_vision_service';
import { neuralOcrService } from '../src/modules/investigate/neural_ocr_service';
import { closeApplicationPool } from '../src/config/database';

const PROJECT_ROOT = path.resolve(__dirname, '../..');
const REF_IMG_DIR = path.join(PROJECT_ROOT, 'data/reference_catalog_images');

describe('Phase 2B — Computer Vision Identity, Reference URL & Real CLIP Verification', () => {
  after(async () => {
    neuralOcrService.shutdownWorker();
    await closeApplicationPool();
  });

  it('1. Bug A & B: Real Decathlon shoe URL downloads listing image, runs CLIP, does not leak Guava as predicted_brand or source_authority as reference_image_url', async () => {
    const report = await investigationOrchestrator.orchestrate({
      url: 'https://www.decathlon.in/p/8832420/men-running-shoes-jogflow-190-1-navy-blue',
    }, null);

    const s6 = report.section_6_visual_packaging;
    assert.strictEqual(s6.evaluation_state, 'COMPLETED');
    assert.strictEqual(s6.image_uploaded, true);
    assert.strictEqual(s6.zero_shot_vision.predicted_category, 'Footwear');

    if (s6.image_comparison?.visual_match_verdict === 'VISUAL_SIMILARITY_ONLY') {
      assert.strictEqual(
        s6.zero_shot_vision.predicted_brand,
        null,
        'Nearest-neighbor brand (Guava) must NEVER populate predicted_brand under VISUAL_SIMILARITY_ONLY'
      );
      assert.strictEqual(
        s6.zero_shot_vision.identity_verification_status,
        'UNVERIFIED_VISUAL_SIMILARITY_ONLY'
      );
      assert.ok(
        s6.zero_shot_vision.matched_reference_brand,
        'matched_reference_brand should preserve nearest catalog neighbor separately'
      );
    }

    const refUrl = s6.image_comparison?.reference_image_url;
    if (refUrl !== null && refUrl !== undefined) {
      assert.ok(
        refUrl.startsWith('http://') || refUrl.startsWith('https://') || refUrl.startsWith('/api/'),
        `reference_image_url must be a real image URL or asset endpoint, got: ${refUrl}`
      );
      assert.ok(
        !refUrl.includes('OFFICIAL_CATALOG_ASSET') &&
        !refUrl.includes('OFFICIAL_MANUFACTURER_ASSET') &&
        !refUrl.includes('AUTHORIZED_MARKETPLACE_ARCHIVE'),
        `reference_image_url must never contain source_authority label: ${refUrl}`
      );
    }
    assert.ok(s6.image_comparison?.reference_authority, 'reference_authority must be preserved separately');
    assert.ok(s6.image_comparison?.reference_image_hash?.length === 64, 'reference_image_hash must be SHA-256');
    assert.ok(s6.image_comparison?.reference_product_identity, 'reference_product_identity must be populated');
  });

  it('2. Reference Image Resolver: never substitutes source_authority, product HTML links, or UNAVAILABLE entries for an image URL', () => {
    const unavailableRef = resolveVerifiedReferenceImageUrl({
      sku: '1805NM01',
      brand: 'Titan',
      title: 'Titan Watch',
      reference_status: 'REFERENCE_UNAVAILABLE',
      source_url: 'https://m.media-amazon.com/images/I/example.jpg',
      source_authority: 'MANUFACTURER_CATALOG_UNAVAILABLE',
      image_sha256: '',
    });
    assert.strictEqual(unavailableRef.url, null);
    assert.strictEqual(unavailableRef.available, false);

    const htmlPageWithoutLocalFile = resolveVerifiedReferenceImageUrl({
      sku: 'NOPE-999',
      brand: 'Guava',
      title: 'Guava Casual Shoes',
      reference_status: 'VERIFIED',
      source_url: 'http://www.flipkart.com/guava-brown-casuals-shoes/p/itme48fe6fwh7492',
      local_image_path: 'data/reference_catalog_images/does_not_exist.jpg',
      source_authority: 'AUTHORIZED_MARKETPLACE_ARCHIVE',
      image_sha256: 'abc',
    });
    assert.strictEqual(htmlPageWithoutLocalFile.url, null);
    assert.strictEqual(htmlPageWithoutLocalFile.available, false);

    const validAmazonImage = resolveVerifiedReferenceImageUrl({
      sku: '77083PP01',
      brand: 'Sonata',
      title: 'Sonata Act Watch',
      reference_status: 'VERIFIED',
      source_url: 'https://m.media-amazon.com/images/I/71cKygr4oUL._SX679_.jpg',
      source_authority: 'OFFICIAL_MANUFACTURER_ASSET',
      image_sha256: 'c2456049d5ed74a07fd4485c0471ce5618107512d3739ec6988dc4f3451a3dbc',
    });
    assert.strictEqual(validAmazonImage.url, 'https://m.media-amazon.com/images/I/71cKygr4oUL._SX679_.jpg');
    assert.strictEqual(validAmazonImage.available, true);
  });

  it('3. CLIP Identity Matrix: Exact product match, same-category different brand, cross-category disparity, and missing reference', async () => {
    const sonataB64 = fs.readFileSync(path.join(REF_IMG_DIR, 'sonata_77083pp01.jpg')).toString('base64');
    const klaurB64 = fs.readFileSync(path.join(REF_IMG_DIR, 'klaur_melbourne_boots.jpg')).toString('base64');
    const tagB64 = fs.readFileSync(path.join(REF_IMG_DIR, 'tag_heuer_cau1116_ba0858.jpg')).toString('base64');

    // A) Exact product match
    const exactReport = await investigationOrchestrator.orchestrate({
      url: 'https://www.amazon.in/dp/77083PP01',
      product_title: 'Sonata Act Analog Black Dial Watch - 77083PP01',
      brand: 'Sonata',
      category: 'Watches',
      image_base64: sonataB64,
    }, null);
    assert.strictEqual(exactReport.section_6_visual_packaging.image_comparison?.visual_match_verdict, 'EXACT_PRODUCT_MATCH');
    assert.strictEqual(exactReport.section_6_visual_packaging.zero_shot_vision.predicted_brand, 'Sonata');
    assert.strictEqual(exactReport.section_6_visual_packaging.zero_shot_vision.identity_verification_status, 'VERIFIED_EXACT_MATCH');
    assert.strictEqual(
      exactReport.section_6_visual_packaging.image_comparison?.reference_image_url,
      'https://m.media-amazon.com/images/I/71cKygr4oUL._SX679_.jpg'
    );

    // B) Similar-looking different brand (Sonata photo submitted with brand Titan)
    const diffBrandClip = await neuralVisionService.inspectImage(undefined, {
      imageBase64: sonataB64,
      expectedBrand: 'Titan',
    });
    assert.strictEqual(diffBrandClip.visual_alignment.verdict, 'VISUAL_SIMILARITY_ONLY');
    assert.strictEqual(diffBrandClip.visual_alignment.identity_verification_status, 'UNVERIFIED_VISUAL_SIMILARITY_ONLY');
    assert.strictEqual(diffBrandClip.visual_alignment.best_matching_reference?.brand, 'Sonata');

    // C) Same-category different SKU (Klaur boots checked against Kielz SKU)
    const sameCatDiffSku = await neuralVisionService.inspectImage(undefined, {
      imageBase64: klaurB64,
      expectedSku: '356K9ZRUHW5N',
    });
    assert.strictEqual(sameCatDiffSku.visual_alignment.verdict, 'VISUAL_SIMILARITY_ONLY');
    assert.strictEqual(sameCatDiffSku.visual_alignment.expected_sku_check?.matched_top_candidate, false);

    // D) Cross-category disparity (TAG Heuer Watch vs Boots SKU 356K9ZRUHW5N)
    const crossCat = await neuralVisionService.inspectImage(undefined, {
      imageBase64: tagB64,
      expectedSku: '356K9ZRUHW5N',
    });
    assert.strictEqual(crossCat.visual_alignment.verdict, 'VISUAL_DISPARITY');
    assert.strictEqual(crossCat.visual_alignment.identity_verification_status, 'IDENTITY_MISMATCH');

    // E) Missing reference (Titan 1805NM01)
    const missingRef = await neuralVisionService.inspectImage(undefined, {
      imageBase64: sonataB64,
      expectedSku: '1805NM01',
    });
    assert.strictEqual(missingRef.inference_status, 'REFERENCE_UNAVAILABLE');
    assert.strictEqual(missingRef.visual_alignment.verdict, 'REFERENCE_UNAVAILABLE');
    assert.strictEqual(missingRef.visual_alignment.best_matching_reference, null);
  });

  it('4. Canonical Taxonomy: maps product labels cleanly to TrustSphere canonical categories', () => {
    assert.strictEqual(classifyCanonicalCategory('Running Shoes Jogflow 190.1', 'Running Shoes', 'DECATHLON').category, 'Footwear');
    assert.strictEqual(classifyCanonicalCategory(undefined, 'Audio').category, 'Electronics');
    assert.strictEqual(classifyCanonicalCategory('Sonata Analog Quartz Men Watch', 'Watches', 'Sonata').category, 'Watches');
  });
});
