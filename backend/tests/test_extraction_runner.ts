import { investigateService } from '../src/modules/investigate/investigate.service';

async function testAllMarketplaces() {
  const testUrls = [
    { name: 'Flipkart', url: 'https://www.flipkart.com/nike-air-max-running-shoes/p/itm123456789' },
    { name: 'Amazon', url: 'https://www.amazon.in/dp/B07VCK776P' },
    { name: 'Myntra', url: 'https://www.myntra.com/shoes/nike/nike-revolution-6-running-shoes/17048704/buy' },
    { name: 'AJIO', url: 'https://www.ajio.com/nike-revolution-6-lace-up-running-shoes/p/469034251_black' },
    { name: 'Decathlon', url: 'https://www.decathlon.in/p/8559090/shoes/mens-running-shoes-jogflow-500-1' },
    { name: 'Croma', url: 'https://www.croma.com/apple-iphone-15-128gb-black-/p/300749' },
    { name: 'Adidas', url: 'https://www.adidas.co.in/samba-og-shoes/B75806.html' },
    { name: 'Sonata', url: 'https://www.sonatawatches.in/product/sonata-poze-sp8005lkm03w.html' },
  ];

  console.log('Testing extraction across marketplaces:');
  for (const item of testUrls) {
    try {
      const res = await investigateService.resolveMarketplaceUrl({ url: item.url });
      console.log(`[${item.name}] Result:`);
      console.log(`  Recognized Platform: ${res.recognized_platform}`);
      console.log(`  Title: ${res.suggested_title}`);
      console.log(`  Brand: ${res.suggested_brand}`);
      console.log(`  Category: ${res.suggested_category}`);
      console.log(`  Observed Price: ${res.suggested_price}`);
      console.log(`  MRP: ${res.suggested_mrp}`);
      console.log(`  Image: ${res.main_image_url ? 'PRESENT' : 'NULL'}`);
      console.log(`  Verification Status: ${res.price_verification_status}`);
      console.log(`  Catalogue Match: ${res.catalogue_match}`);
    } catch (err: any) {
      console.error(`[${item.name}] ERROR:`, err.message);
    }
  }
}

testAllMarketplaces().catch(console.error);
