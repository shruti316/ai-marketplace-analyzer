import assert from 'node:assert';
import {
  computeHammingDistanceHex,
  findCrossListingMatches,
  normalizeCanonicalUrlKey,
  imageReuseService,
} from '../src/modules/investigate/image_reuse_service';

async function runImageReuseTests() {
  console.log('Running Cross-Listing Image Reuse Service Tests...');

  // 1. Hamming distance math
  assert.strictEqual(computeHammingDistanceHex('0000000000000000', '0000000000000000'), 0);
  assert.strictEqual(computeHammingDistanceHex('0000000000000000', '000000000000000f'), 4);
  assert.strictEqual(computeHammingDistanceHex('ffffffffffffffff', '0000000000000000'), 64);
  assert.strictEqual(computeHammingDistanceHex('short', '0000000000000000'), null);

  // 2. Canonical URL normalization
  assert.strictEqual(
    normalizeCanonicalUrlKey('https://www.amazon.in/dp/B07PR1CL3S/?ref=abc'),
    'amazon.in/dp/B07PR1CL3S'
  );

  // 3. Cross-listing exact SHA-256 & perceptual dHash near-duplicate detection
  const targetSha = 'a'.repeat(64);
  const candidates = [
    // Same URL key -> must NOT self-match
    {
      investigation_id: 'inv_other_1',
      canonical_url_key: 'amazon.in/dp/B07PR1CL3S',
      marketplace: 'amazon.in',
      product_title: 'Same Listing Re-scan',
      listing_url: 'https://www.amazon.in/dp/B07PR1CL3S',
      image_sha256: targetSha,
      perceptual_dhash: '0f0f0f0f0f0f0f0f',
    },
    // Different listing, identical SHA-256 -> EXACT_SHA256 match
    {
      investigation_id: 'inv_other_2',
      canonical_url_key: 'flipkart.com/clone/p/itm999',
      marketplace: 'flipkart.com',
      product_title: 'Clone Seller Headphones',
      listing_url: 'https://www.flipkart.com/clone/p/itm999',
      image_sha256: targetSha,
      perceptual_dhash: '0f0f0f0f0f0f0f0f',
    },
    // Different listing, different bytes, dHash distance = 2 (<= 5) -> PERCEPTUAL_DHASH match
    {
      investigation_id: 'inv_other_3',
      canonical_url_key: 'meesho.com/copy/p/123',
      marketplace: 'meesho.com',
      product_title: 'Compressed Stock Photo Copy',
      listing_url: 'https://www.meesho.com/copy/p/123',
      image_sha256: 'b'.repeat(64),
      perceptual_dhash: '0f0f0f0f0f0f0f0c', // XOR with f = 3 -> popcount 2
    },
    // Completely different image (dHash distance 32) -> must NOT match
    {
      investigation_id: 'inv_other_4',
      canonical_url_key: 'amazon.in/dp/B999999999',
      marketplace: 'amazon.in',
      product_title: 'Unrelated Mug',
      listing_url: 'https://www.amazon.in/dp/B999999999',
      image_sha256: 'c'.repeat(64),
      perceptual_dhash: 'f0f0f0f0f0f0f0f0',
    },
  ];

  const matches = findCrossListingMatches(
    {
      imageSha256: targetSha,
      perceptualDhash: '0f0f0f0f0f0f0f0f',
      canonicalUrlKey: 'amazon.in/dp/B07PR1CL3S',
      investigationId: 'inv_current',
    },
    candidates
  );

  assert.strictEqual(matches.length, 2, 'Should detect 2 distinct cross-listing matches (1 SHA-256 + 1 near dHash)');
  assert.strictEqual(matches[0].match_type, 'EXACT_SHA256');
  assert.strictEqual(matches[1].match_type, 'PERCEPTUAL_DHASH');
  assert.strictEqual(matches[1].hamming_distance, 2);

  // 4. Empty input returns NOT_EVALUATED cleanly
  const emptyRes = await imageReuseService.evaluateAndRecordReuse({});
  assert.strictEqual(emptyRes.reuse_status, 'NOT_EVALUATED');
  assert.strictEqual(emptyRes.phash, null);

  // 5. Optional Live MySQL round-trip verification when CI_MYSQL_LIVE=true
  if (process.env.CI_MYSQL_LIVE === 'true') {
    const { getApplicationPool, closeApplicationPool } = await import('../src/config/database');
    const pool = getApplicationPool();
    const shaLive = 'd'.repeat(64);
    const dhashLive = '1234567890abcdef';
    const invA = `inv_reusetest_a_${Date.now()}`;
    const invB = `inv_reusetest_b_${Date.now()}`;
    try {
      const first = await imageReuseService.evaluateAndRecordReuse({
        imageSha256: shaLive,
        perceptualDhash: dhashLive,
        listingUrl: 'https://www.amazon.in/dp/B0REUSETEST1',
        marketplace: 'amazon.in',
        productTitle: 'Original Reusable Test Listing',
        investigationId: invA,
      });
      assert.strictEqual(first.reuse_status, 'UNIQUE_LISTING_PHOTO');

      const second = await imageReuseService.evaluateAndRecordReuse({
        imageSha256: shaLive,
        perceptualDhash: dhashLive,
        listingUrl: 'https://www.flipkart.com/reusetest/p/itm2',
        marketplace: 'flipkart.com',
        productTitle: 'Duplicate Reusable Test Listing',
        investigationId: invB,
      });
      assert.strictEqual(second.reuse_status, 'REUSED_ACROSS_LISTINGS');
      assert.ok(second.duplicates_found_in_catalogue >= 1);
      console.log('PASS: Live MySQL cross-listing image reuse round-trip verified.');
    } finally {
      await pool.query('DELETE FROM listing_image_hashes WHERE investigation_id IN (?, ?)', [invA, invB]);
      await closeApplicationPool();
    }
  }

  console.log('ALL CROSS-LISTING IMAGE REUSE TESTS PASSED (100%).');
}

runImageReuseTests().catch((err) => {
  console.error('Image reuse test failed:', err);
  process.exit(1);
});
