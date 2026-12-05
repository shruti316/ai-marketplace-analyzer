import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { BrandVsMarketplaceVisualCard } from '../components/vision/BrandVsMarketplaceVisualCard';

describe('Part 2: BrandVsMarketplaceVisualCard', () => {
  it('renders photos, CLIP similarity, colour diff, sharpness, photo count, and price side by side', () => {
    render(
      <BrandVsMarketplaceVisualCard
        visual={{
          status: 'ASSESSED',
          brand_product: {
            title: 'Official Brand Sneaker',
            marketplace: 'Brand Site',
            price_inr: 4999,
            photo_count: 2,
            photos: ['https://brand.example/1.jpg'],
            sharpness_score: 520.4,
          },
          marketplace_product: {
            title: 'Marketplace Sneaker',
            marketplace: 'Flipkart',
            price_inr: 3499,
            photo_count: 3,
            photos: ['https://mkt.example/1.jpg'],
            sharpness_score: 380.2,
          },
          clip_similarity_pct: 91,
          foreground_color_diff: 28.5,
          color_status: 'ASSESSED',
          verdict: 'DIFFERENT',
          reason: 'Visible foreground colour difference (ΔE 28.5) on matching product view; may be a different variant.',
          price_difference_inr: -1500,
          zero_penalty_applied: true,
        }}
      />
    );

    expect(screen.getByText(/Brand Site vs Marketplace Visual Comparison/i)).toBeTruthy();
    expect(screen.getByText('91%')).toBeTruthy();
    expect(screen.getByText('28.5')).toBeTruthy();
    expect(screen.getByText('520.4')).toBeTruthy();
    expect(screen.getByText('380.2')).toBeTruthy();
    expect(screen.getByText('2 / 3')).toBeTruthy();
    expect(screen.getByText('DIFFERENT')).toBeTruthy();
    expect(screen.queryByText(/fake|counterfeit/i)).toBeNull();
  });

  it('renders UNASSESSED cleanly when photos are missing', () => {
    render(
      <BrandVsMarketplaceVisualCard
        visual={{
          status: 'UNASSESSED',
          brand_product: { title: 'Brand Item', marketplace: 'Brand Site', price_inr: null, photo_count: 0, photos: [], sharpness_score: null },
          marketplace_product: { title: 'Mkt Item', marketplace: 'Amazon', price_inr: null, photo_count: 0, photos: [], sharpness_score: null },
          clip_similarity_pct: null,
          foreground_color_diff: null,
          color_status: 'UNASSESSED',
          verdict: 'UNASSESSED',
          reason: 'Listing or comparison photos absent (UNASSESSED, zero penalty).',
          price_difference_inr: null,
          zero_penalty_applied: true,
        }}
      />
    );

    expect(screen.getAllByText(/No photos \(UNASSESSED\)/i).length).toBe(2);
  });
});
