import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { ListingVsBuyerPhotosCard } from '../components/vision/ListingVsBuyerPhotosCard';

describe('Part 1: ListingVsBuyerPhotosCard', () => {
  it('renders clean 2x3 gallery without duplicate lower review cards and opens inspection lightbox on click', () => {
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
    expect(screen.getByText(/1 Consistent · 0 Minor Diff · 1 Mismatch/i)).toBeTruthy();
    expect(screen.getByText(/may be a different variant/i)).toBeTruthy();
    expect(screen.getByText(/A\. Listing Product Images/i)).toBeTruthy();
    expect(screen.getByText(/B\. Buyer Review Images \(2\/6\)/i)).toBeTruthy();
    expect(screen.queryByText(/fake|counterfeit/i)).toBeNull();
    // Redundant lower Review #1 / Review #2 cards removed
    expect(screen.queryByText(/^Review #1$/)).toBeNull();

    // Clicking buyer tile opens enlarged inspection lightbox
    const buyerImg = screen.getByAltText('Buyer review image 2');
    fireEvent.click(buyerImg);
    expect(screen.getByRole('dialog', { name: /Photo Inspection Modal/i })).toBeTruthy();
    expect(screen.getByText(/CLIP Similarity: 84%/i)).toBeTruthy();
  });

  it('renders 6 listing images and "No buyer review photos found" with manual upload when buyer photos are absent', () => {
    render(
      <ListingVsBuyerPhotosCard
        comparison={null}
        listingImages={[
          'https://example.com/l1.jpg',
          'https://example.com/l2.jpg',
          'https://example.com/l3.jpg',
          'https://example.com/l4.jpg',
          'https://example.com/l5.jpg',
          'https://example.com/l6.jpg',
        ]}
      />
    );
    expect(screen.getByText(/A\. Listing Product Images \(6\/6\)/i)).toBeTruthy();
    expect(screen.getByText(/B\. Buyer Review Images \(0\/6\)/i)).toBeTruthy();
    expect(screen.getByText(/No buyer review photos found or provided/i)).toBeTruthy();
    expect(screen.getByText(/Add Buyer Photos \(0\/6\)/i)).toBeTruthy();
  });

  it('renders 6 listing + 6 buyer images independently with review metadata without padding', () => {
    const urls = (p: string) => Array.from({ length: 6 }, (_, i) => `https://example.com/${p}${i + 1}.jpg`);
    render(
      <ListingVsBuyerPhotosCard
        comparison={{
          status: 'ASSESSED',
          summary: { total: 6, consistent: 4, minor_differences: 2, visual_mismatch: 0, insufficient_evidence: 0, different: 0, cannot_tell: 0 },
          listing_images: urls('list').map((u) => ({ image_url: u, source: 'URL_LISTING_PHOTO' })),
          buyer_images: urls('buyer').map((u, i) => ({
            image_url: u,
            source: 'Amazon India Review Photo',
            rating: 5,
            review_snippet: `Clean stitching on pair ${i + 1}`,
            verdict: i < 4 ? 'Consistent' : 'Minor Differences',
          })),
          pairs: urls('buyer').map((u, i) => ({
            target_index: i,
            target_image_url: u,
            target_source: 'Amazon India Review Photo',
            rating: 5,
            review_snippet: `Clean stitching on pair ${i + 1}`,
            best_listing_index: i,
            best_listing_image_url: `https://example.com/list${i + 1}.jpg`,
            clip_similarity: 0.89,
            structural_similarity: 0.91,
            foreground_color_diff: 6.1,
            foreground_reliable: true,
            color_status: 'ASSESSED',
            verdict: i < 4 ? 'Consistent' : 'Minor Differences',
            reason: 'Shape and design align with listing.',
          })),
          thresholds_status: 'PROVISIONAL_PENDING_USER_CALIBRATION',
          zero_penalty_applied: true,
        }}
      />
    );
    expect(screen.getByText(/A\. Listing Product Images \(6\/6\)/i)).toBeTruthy();
    expect(screen.getByText(/B\. Buyer Review Images \(6\/6\)/i)).toBeTruthy();
    expect(screen.getAllByText(/Clean stitching on pair/i).length).toBeGreaterThan(0);
  });
});
