import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { ListingPackagingCheckPanel } from '../components/vision/ListingPackagingCheckPanel';

describe('Stage 4: ListingPackagingCheckPanel', () => {
  it('renders strict selling-price-above-MRP warning and UNASSESSED zero-penalty states', () => {
    render(
      <ListingPackagingCheckPanel
        conflicts={{
          mrp_status: 'MATCH',
          mrp_matches_listing_claimed_mrp: true,
          observed_price_exceeds_printed_mrp: true,
          mrp_high_confidence: true,
          mrp_read_confidence: 0.94,
          net_quantity_status: 'UNVERIFIABLE',
          brand_relation_status: 'UNVERIFIABLE',
          manufacturer_matches_listing_brand: null,
          expiry_status: 'UNVERIFIABLE',
          field_statuses: {
            mrp: 'ASSESSED',
            selling_vs_mrp: 'ASSESSED',
            net_quantity: 'UNASSESSED',
            brand: 'UNASSESSED',
            expiry: 'UNASSESSED',
          },
          zero_penalty_applied: true,
          conflicts_count: 1,
          summary_notes: ['Observed selling price (₹101.00) exceeds printed packaging MRP (₹100.00).'],
        }}
      />
    );

    expect(screen.getByText(/Stage 4 — Listing vs Printed Label Check/i)).toBeTruthy();
    expect(screen.getByText(/EXCEEDS PRINTED MRP/i)).toBeTruthy();
    expect(screen.getByText(/Observed selling price \(₹101\.00\) exceeds printed packaging MRP \(₹100\.00\)\./i)).toBeTruthy();
    expect(screen.getAllByText(/UNASSESSED \(Zero Penalty\)/i).length).toBeGreaterThanOrEqual(2);
  });

  it('renders UNASSESSED fallback cleanly when conflicts are missing', () => {
    render(<ListingPackagingCheckPanel conflicts={null} />);
    expect(screen.getByText(/Listing-vs-packaging comparison is UNASSESSED/i)).toBeTruthy();
  });
});
