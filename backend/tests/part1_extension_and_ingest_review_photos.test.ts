import assert from 'assert';
import fs from 'fs';
import path from 'path';
import vm from 'vm';
import { ingestPayloadSchema } from '../src/modules/ingest/ingest.schemas';
import { compareListingAndBuyerPhotos } from '../src/modules/investigate/neural_vision_service';
import { urlRetrieverService } from '../src/modules/investigate/url_retriever';

function runAdapterScript(
  relPath: string,
  globalName: 'AmazonAdapter' | 'FlipkartAdapter',
  urlStr: string,
  reviewImgs: Array<{ src: string }>
) {
  const code = fs.readFileSync(path.resolve(__dirname, '../..', relPath), 'utf-8');
  const fakeWindow: any = {
    location: {
      href: urlStr,
      pathname: new URL(urlStr).pathname,
      search: new URL(urlStr).search,
    },
  };
  const fakeDoc: any = {
    querySelector: () => null,
    querySelectorAll: (selector: string) => {
      if (selector.includes('review-image-tile') || selector.includes(' img')) {
        return reviewImgs.map((it) => ({
          src: it.src,
          getAttribute: (attr: string) => (attr === 'src' ? it.src : null),
        }));
      }
      return [];
    },
  };
  const sandbox: any = {
    window: fakeWindow,
    document: fakeDoc,
    console,
    URL,
    Set,
    Math,
    JSON,
    parseFloat,
  };
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox);
  return JSON.parse(JSON.stringify(sandbox.window[globalName].extract()));
}

async function run() {
  // 1. Amazon extension extracts review_images without buyer names or avatars
  const amz = runAdapterScript('extension/adapters/amazon.js', 'AmazonAdapter', 'https://www.amazon.in/dp/B0TEST1234', [
    { src: 'https://m.media-amazon.com/images/I/71sample._SY88.jpg' },
    { src: 'https://m.media-amazon.com/images/S/amazon-avatars-global/default_avatar.png' },
  ]);
  assert.deepStrictEqual(amz.review_images, ['https://m.media-amazon.com/images/I/71sample._SL1000_.jpg']);
  assert.strictEqual(typeof amz.review_images[0], 'string');

  // 2. Flipkart extension extracts review_images without sprites/icons or buyer names
  const fk = runAdapterScript('extension/adapters/flipkart.js', 'FlipkartAdapter', 'https://www.flipkart.com/sample/p/itm1?pid=PIDTEST123', [
    { src: 'https://rukminim2.flixcart.com/blobio/128/128/sample/img.jpg?q=90' },
    { src: 'https://rukminim2.flixcart.com/image/128/128/xif0q/shoe/a/b/c.jpg?q=70' },
    { src: 'https://static-assets-web.flixcart.com/www/linchpin/fk-cp-zion/img/icon.svg' },
  ]);
  assert(fk.review_images.includes('https://rukminim2.flixcart.com/image/832/832/xif0q/shoe/a/b/c.jpg?q=70'));
  assert(!fk.review_images.some((u: string) => u.includes('icon.svg')));

  // 3. Ingest schema validates review_images
  const parsed = ingestPayloadSchema.parse({
    url: 'https://www.amazon.in/dp/B0TEST1234',
    title: 'Sample Product',
    review_images: amz.review_images,
    images: ['https://m.media-amazon.com/images/I/81main.jpg'],
  });
  assert.strictEqual(parsed.review_images.length, 1);

  // 4. Empty buyer inputs return UNASSESSED cleanly with zero penalty
  const emptyCmp = await compareListingAndBuyerPhotos({ listingUrls: [], buyerInputs: [] });
  assert.strictEqual(emptyCmp.status, 'UNASSESSED');
  assert.strictEqual(emptyCmp.zero_penalty_applied, true);

  // 5. URL-paste SSR review image extraction retrieves Amazon/Flipkart photos cleanly (zero buyer names)
  const ssrAmz = urlRetrieverService.parseDomReviewImages(`
    <div data-hook="review">
      <span class="a-profile-name">Private Buyer Name</span>
      <img data-hook="review-image-tile" src="https://m.media-amazon.com/images/I/81amzreview._SY88.jpg" />
      <img src="https://m.media-amazon.com/images/S/amazon-avatars-global/avatar.png" />
    </div>
  `);
  assert.deepStrictEqual(ssrAmz, ['https://m.media-amazon.com/images/I/81amzreview._SL1000_.jpg']);
  assert(!JSON.stringify(ssrAmz).includes('Private Buyer Name'));

  const ssrFk = urlRetrieverService.parseDomReviewImages(`
    <div class="_27M-vq">
      <p class="_2sc7ZR">Another Buyer</p>
      <img src="https://rukminim2.flixcart.com/image/128/128/xif0q/bottle/1/2/3.jpg?q=70" />
    </div>
  `);
  assert.deepStrictEqual(ssrFk, ['https://rukminim2.flixcart.com/image/832/832/xif0q/bottle/1/2/3.jpg?q=70']);

  console.log('PASS: Amazon & Flipkart extension + SSR URL-paste review_images extraction, ingest schema, and UNASSESSED comparison verified.');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
