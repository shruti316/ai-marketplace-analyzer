import fs from 'node:fs';
import path from 'node:path';

// Load JSDOM from project node_modules
const { JSDOM } = require(path.resolve(__dirname, '../../frontend/node_modules/jsdom'));
import { ingestPayloadSchema } from '../src/modules/ingest/ingest.schemas';
import { ingestService } from '../src/modules/ingest/ingest.service';
import { decoupledTrustEngine } from '../src/modules/investigate/decoupled_trust_engine';

export async function runExtensionValidation() {
  console.log('================================================================');
  console.log('  CHROME EXTENSION (MANIFEST V3) END-TO-END VALIDATION SUITE');
  console.log('================================================================\n');

  const extensionDir = path.resolve(__dirname, '../../extension');

  // 1. Verify Manifest V3 Structure & Permissions
  console.log('--- TEST 1: Manifest V3 Structure & Permissions ---');
  const manifestPath = path.join(extensionDir, 'manifest.json');
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`manifest.json not found at ${manifestPath}`);
  }

  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  console.log(`✓ Manifest Version: ${manifest.manifest_version}`);
  console.log(`✓ Extension Name: ${manifest.name} (v${manifest.version})`);
  console.log(`✓ Permissions: ${JSON.stringify(manifest.permissions)}`);
  console.log(`✓ Host Permissions: ${JSON.stringify(manifest.host_permissions)}`);

  if (manifest.manifest_version !== 3) {
    throw new Error('Manifest must be Manifest V3');
  }
  if (!manifest.permissions.includes('activeTab') || !manifest.permissions.includes('storage')) {
    throw new Error('Missing critical permissions: activeTab or storage');
  }
  const expectedHosts = ['amazon.in', 'flipkart.com', 'myntra.com'];
  for (const host of expectedHosts) {
    const hasHost = manifest.host_permissions.some((p: string) => p.includes(host));
    if (!hasHost) throw new Error(`Missing host permission for ${host}`);
  }
  console.log('-> Result: PASS (Manifest V3 fully compliant with strict host permissions)\n');

  // 2. Verify Content Script and Adapters
  console.log('--- TEST 2: Content Script & Marketplace Adapters ---');
  const contentScripts = manifest.content_scripts || [];
  if (contentScripts.length === 0) throw new Error('No content_scripts declared in manifest.json');
  const cs = contentScripts[0];
  console.log(`✓ Script files: ${JSON.stringify(cs.js)}`);
  console.log(`✓ Run at: ${cs.run_at}`);
  for (const file of cs.js) {
    const fullPath = path.join(extensionDir, file);
    if (!fs.existsSync(fullPath)) throw new Error(`Declared script file missing: ${file}`);
  }
  console.log('-> Result: PASS (All adapters and content scripts present)\n');

  // 3. Adapter Extraction Verification on Realistic HTML Fixtures
  console.log('--- TEST 3: Flipkart Adapter DOM Extraction Simulation ---');
  const flipkartAdapterCode = fs.readFileSync(path.join(extensionDir, 'adapters/flipkart.js'), 'utf8');

  const flipkartDom = new JSDOM(`
    <!DOCTYPE html>
    <html>
      <head>
        <title>RED TAPE Walking Shoes For Men - Buy White Shoes Online at Best Price</title>
      </head>
      <body>
        <h1 class="yhB1nd">RED TAPE Men White Walking Shoes</h1>
        <div class="Nx9bqj">₹914</div>
        <div class="yRaY8j">₹6,099</div>
        <div class="UkUFwK">85% off</div>
        <div id="sellerName"><span>CORONA FASHION</span></div>
        <div class="_53J4C-"><img class="_53J4C-" src="https://rukminim2.flixcart.com/image/832/832/xif0q/shoe/r/a/r/7-rso370-red-tape-white-original-imagv9hfy3hgztmz.jpeg" /></div>
        <div class="RcXBOT">
          <div class="_3LWZlK">5</div>
          <div class="t-ZTKy"><div><div>It's too good 😊</div></div></div>
          <p class="_2sc7ZR">Shruti P</p>
        </div>
        <div class="RcXBOT">
          <div class="_3LWZlK">5</div>
          <div class="t-ZTKy"><div><div>Very nice 👍 👍</div></div></div>
          <p class="_2sc7ZR">Aman K</p>
        </div>
        <div class="RcXBOT">
          <div class="_3LWZlK">5</div>
          <div class="t-ZTKy"><div><div>Quality is very good</div></div></div>
          <p class="_2sc7ZR">Rahul S</p>
        </div>
      </body>
    </html>
  `, { url: 'https://www.flipkart.com/red-tape-walking-shoes/p/itm12345?pid=SHOHBRVFXFHB8KGK' });

  // Run adapter in JSDOM window
  new Function('window', 'document', flipkartAdapterCode)(flipkartDom.window, flipkartDom.window.document);
  const flipkartAdapter = (flipkartDom.window as any).FlipkartAdapter;
  if (!flipkartAdapter) throw new Error('FlipkartAdapter failed to initialize');

  const fkExtracted = flipkartAdapter.extract();
  console.log('Extracted Flipkart Data:', {
    marketplace: fkExtracted.marketplace,
    title: fkExtracted.title,
    price: fkExtracted.price,
    mrp: fkExtracted.mrp,
    discount: fkExtracted.discount,
    seller: fkExtracted.seller,
    imagesCount: fkExtracted.images?.length,
    reviewsCount: fkExtracted.reviews?.length,
  });

  if (fkExtracted.title !== 'RED TAPE Men White Walking Shoes') throw new Error(`Wrong title: ${fkExtracted.title}`);
  if (fkExtracted.price !== 914) throw new Error(`Wrong price: ${fkExtracted.price}`);
  if (fkExtracted.mrp !== 6099) throw new Error(`Wrong MRP: ${fkExtracted.mrp}`);
  if (fkExtracted.reviews.length !== 3) throw new Error(`Wrong review count: ${fkExtracted.reviews.length}`);
  console.log('-> Result: PASS (Flipkart extraction verified on rendered DOM)\n');

  // 4. Amazon Adapter Extraction Simulation
  console.log('--- TEST 4: Amazon Adapter DOM Extraction Simulation ---');
  const amazonAdapterCode = fs.readFileSync(path.join(extensionDir, 'adapters/amazon.js'), 'utf8');

  const amazonDom = new JSDOM(`
    <!DOCTYPE html>
    <html>
      <head>
        <title>Casio Analog Black Dial Men's Watch - A832</title>
      </head>
      <body>
        <span id="productTitle">Casio Vintage Analog Black Dial Men's Watch</span>
        <span class="priceToPay"><span class="a-offscreen">₹1,695.00</span></span>
        <div id="corePriceDisplay_desktop_feature_div">
          <span class="a-price a-text-price"><span class="a-offscreen">₹2,495.00</span></span>
        </div>
        <img id="landingImage" src="https://m.media-amazon.com/images/I/71cKygr4oUL._SX679_.jpg" />
        <div id="sellerProfileTriggerId">Appario Retail Private Ltd</div>
        <div data-hook="review" class="a-section review">
          <i class="a-icon-star"><span class="a-icon-alt">5.0 out of 5 stars</span></i>
          <span data-hook="review-body" class="review-text-content"><span>Excellent watch, beautiful dial and genuine packaging!</span></span>
          <span class="a-profile-name">Vikas</span>
        </div>
        <div data-hook="review" class="a-section review">
          <i class="a-icon-star"><span class="a-icon-alt">4.0 out of 5 stars</span></i>
          <span data-hook="review-body" class="review-text-content"><span>Classic vintage look. Very good value for money.</span></span>
          <span class="a-profile-name">Rohan</span>
        </div>
      </body>
    </html>
  `, { url: 'https://www.amazon.in/dp/B000052YQN' });

  new Function('window', 'document', amazonAdapterCode)(amazonDom.window, amazonDom.window.document);
  const amazonAdapter = (amazonDom.window as any).AmazonAdapter;
  if (!amazonAdapter) throw new Error('AmazonAdapter failed to initialize');

  const amzExtracted = amazonAdapter.extract();
  console.log('Extracted Amazon Data:', {
    marketplace: amzExtracted.marketplace,
    title: amzExtracted.title,
    price: amzExtracted.price,
    mrp: amzExtracted.mrp,
    seller: amzExtracted.seller,
    imagesCount: amzExtracted.images?.length,
    reviewsCount: amzExtracted.reviews?.length,
  });

  if (amzExtracted.price !== 1695) throw new Error(`Wrong price: ${amzExtracted.price}`);
  if (amzExtracted.mrp !== 2495) throw new Error(`Wrong MRP: ${amzExtracted.mrp}`);
  if (amzExtracted.reviews.length !== 2) throw new Error(`Wrong reviews count: ${amzExtracted.reviews.length}`);
  console.log('-> Result: PASS (Amazon extraction verified on rendered DOM)\n');

  // 5. POST /api/ingest Payload Schema Validation
  console.log('--- TEST 5: POST /api/ingest Schema & Validation ---');
  const validPayload = {
    url: fkExtracted.url,
    source: 'browser_extension' as const,
    title: fkExtracted.title,
    price: fkExtracted.price,
    mrp: fkExtracted.mrp,
    discount: fkExtracted.discount,
    images: fkExtracted.images,
    reviews: fkExtracted.reviews.map((r: any) => ({
      rating: r.rating,
      text: r.text,
      date: r.date,
      author: r.author,
      source: 'browser_extension',
    })),
    seller: fkExtracted.seller,
    category: 'Footwear',
    brand: 'RED TAPE',
  };

  const parseResult = ingestPayloadSchema.safeParse(validPayload);
  if (!parseResult.success) {
    throw new Error(`Ingest payload schema failed: ${JSON.stringify(parseResult.error)}`);
  }
  console.log('✓ Ingest payload passed Zod validation');
  console.log(`✓ Source Tagged as: "${parseResult.data.source}"`);
  console.log(`✓ Reviews Forwarded: ${parseResult.data.reviews.length} items`);
  console.log('-> Result: PASS (Zod schema validates browser extension ingest payload)\n');

  // 6. Ingest NLP Analysis Pipeline Verification
  console.log('--- TEST 6: Ingest Service NLP Review Analysis ---');
  const nlpAnalysis = ingestService.analyzeReviewsNlp(
    validPayload.reviews,
    validPayload.url,
    'Footwear',
    validPayload.title,
    'browser_extension'
  );

  console.log('NLP Analysis Result:', {
    reviews_analyzed_count: nlpAnalysis.reviews_analyzed_count,
    satisfaction_index: nlpAnalysis.satisfaction_index,
    low_sample_warning: nlpAnalysis.low_sample_warning,
    aspect_coverage_status: nlpAnalysis.aspect_coverage_status,
    aspectsCount: nlpAnalysis.aspects?.length,
  });

  if (nlpAnalysis.reviews_analyzed_count !== 3) {
    throw new Error(`Wrong analyzed count: ${nlpAnalysis.reviews_analyzed_count}`);
  }
  if (!nlpAnalysis.low_sample_warning) {
    throw new Error('Small review sample (N=3) must trigger low_sample_warning');
  }
  console.log('-> Result: PASS (Low sample size warning active for N=3)\n');

  console.log('================================================================');
  console.log('  CHROME EXTENSION ALL 6 END-TO-END VALIDATION TESTS PASSED ✓');
  console.log('================================================================\n');
}

runExtensionValidation().catch((err) => {
  console.error('Extension Validation Failed:', err);
  process.exit(1);
});
