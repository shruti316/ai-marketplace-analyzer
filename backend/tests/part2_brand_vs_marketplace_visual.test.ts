import assert from 'assert';
import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { visualCompareSchema } from '../src/modules/comparison/comparison.schemas';
import { comparisonService } from '../src/modules/comparison/comparison.service';

const PROJECT_ROOT = path.resolve(__dirname, '../..');
const VENV_PYTHON = path.resolve(PROJECT_ROOT, '.venv/Scripts/python.exe');
const PYTHON_EXE = fs.existsSync(VENV_PYTHON) ? VENV_PYTHON : 'python';

function makeSyntheticShoeBase64(rgb: [number, number, number]): string {
  const py = `
import base64, io
from PIL import Image, ImageDraw, ImageFont
im = Image.new("RGB", (600, 600), (248, 245, 240))
d = ImageDraw.Draw(im)
d.rounded_rectangle([90, 180, 510, 420], radius=45, fill=(${rgb[0]}, ${rgb[1]}, ${rgb[2]}), outline=(30, 25, 20), width=6)
d.rectangle([105, 375, 495, 420], fill=(238, 235, 228), outline=(45, 40, 35), width=3)
for x in range(180, 340, 24):
    d.line([(x, 195), (x + 12, 265)], fill=(242, 242, 242), width=5)
d.text((190, 275), "OFFICIAL BRAND MODEL", fill=(245, 242, 236), font=ImageFont.load_default())
buf = io.BytesIO()
im.save(buf, format="PNG")
print("data:image/png;base64," + base64.b64encode(buf.getvalue()).decode())
`.trim();
  return execFileSync(PYTHON_EXE, ['-c', py], { cwd: PROJECT_ROOT, encoding: 'utf-8' }).trim();
}

async function run() {
  // 1. Missing photos return UNASSESSED with zero penalty and no invented values
  const validEmpty = visualCompareSchema.parse({
    brand_product: { title: 'Official Shoe', marketplace: 'Brand Site', price_inr: 3999, images: [] },
    marketplace_product: { title: 'Listing Shoe', marketplace: 'Flipkart', price_inr: 2499, images: [] },
  });
  const unassessed = await comparisonService.compareBrandVsMarketplaceVisual(validEmpty);
  assert.strictEqual(unassessed.status, 'UNASSESSED');
  assert.strictEqual(unassessed.verdict, 'UNASSESSED');
  assert.strictEqual(unassessed.clip_similarity_pct, null);
  assert.strictEqual(unassessed.foreground_color_diff, null);
  assert.strictEqual(unassessed.brand_product.photo_count, 0);
  assert.strictEqual(unassessed.marketplace_product.photo_count, 0);
  assert.strictEqual(unassessed.brand_product.sharpness_score, null);
  assert.strictEqual(unassessed.price_difference_inr, -1500);
  assert.strictEqual(unassessed.zero_penalty_applied, true);

  // 2. Real CLIP + GrabCut comparison between Brand Shoe and differently coloured Marketplace Shoe
  const brandB64 = makeSyntheticShoeBase64([28, 42, 130]);
  const mktRedB64 = makeSyntheticShoeBase64([185, 32, 36]);
  const assessed = await comparisonService.compareBrandVsMarketplaceVisual({
    brand_product: { title: 'Official Blue Runner', marketplace: 'Official Brand Store', price_inr: 3999, images: [brandB64] },
    marketplace_product: { title: 'Marketplace Runner', marketplace: 'Amazon India', price_inr: 3599, images: [mktRedB64] },
  });

  assert.strictEqual(assessed.status, 'ASSESSED');
  assert.strictEqual(assessed.brand_product.photo_count, 1);
  assert.strictEqual(assessed.marketplace_product.photo_count, 1);
  assert(typeof assessed.brand_product.sharpness_score === 'number' && assessed.brand_product.sharpness_score > 0);
  assert(typeof assessed.marketplace_product.sharpness_score === 'number' && assessed.marketplace_product.sharpness_score > 0);
  assert(typeof assessed.clip_similarity_pct === 'number');
  assert(typeof assessed.foreground_color_diff === 'number' && assessed.foreground_color_diff >= 22);
  assert.strictEqual(assessed.verdict, 'Visual Mismatch');
  assert(assessed.reason.toLowerCase().includes('may be a different variant'));
  assert(!assessed.reason.toLowerCase().includes('fake'));
  assert.strictEqual(assessed.price_difference_inr, -400);

  console.log('PASS: Part 2 Brand Site vs Marketplace visual comparison (CLIP, colour diff, sharpness, photo count, price, UNASSESSED) verified.');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
