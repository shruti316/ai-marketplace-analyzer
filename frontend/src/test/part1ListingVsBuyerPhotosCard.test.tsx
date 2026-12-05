import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { ListingVsBuyerPhotosCard } from '../components/vision/ListingVsBuyerPhotosCard';

describe('Part 1: ListingVsBuyerPhotosCard', () => {
  it('renders side-by-side photo verdicts, summary counts, and variant note without fake claims', () => {
    render(
      <ListingVsBuyerPhotosCard
        comparison={{
          status: 'ASSESSED',
          summary: { total: 2, consistent: 1, different: 1, cannot_tell: 0 },
          thresholds_status: 'PROVISIONAL_PENDING_USER_CALIBRATION',
          zero_penalty_applied: true,
          pairs: [
            {
              target_index: 0,
              target_image_url: 'https://example.com/buyer1.jpg',
              best_listing_index: 0,
              best_listing_image_url: 'https://example.com/list1.jpg',
              clip_similarity: 0.91,
              foreground_color_diff: 6.4,
              foreground_reliable: true,
              color_status: 'ASSESSED',
              verdict: 'CONSISTENT',
              reason: 'Consistent product view and foreground colour.',
            },
            {
              target_index: 1,
              target_image_url: 'https://example.com/buyer2.jpg',
              best_listing_index: 0,
              best_listing_image_url: 'https://example.com/list1.jpg',
              clip_similarity: 0.84,
              foreground_color_diff: 34.2,
              foreground_reliable: true,
              color_status: 'ASSESSED',
              verdict: 'DIFFERENT',
              reason: 'Visible foreground colour difference; may be a different variant.',
            },
          ],
        }}
      />
    );

    expect(screen.getByText(/Listing vs Buyer Photos/i)).toBeTruthy();
    expect(screen.getByText(/1 Consistent · 1 Different · 0 Cannot Tell/i)).toBeTruthy();
    expect(screen.getByText(/may be a different variant/i)).toBeTruthy();
    expect(screen.queryByText(/fake|counterfeit/i)).toBeNull();
  });

  it('renders UNASSESSED fallback with zero penalty when no buyer photos are present', () => {
    render(<ListingVsBuyerPhotosCard comparison={null} />);
    expect(screen.getByText(/No buyer review photos provided or captured \(UNASSESSED, zero penalty applied\)/i)).toBeTruthy();
  });
});
