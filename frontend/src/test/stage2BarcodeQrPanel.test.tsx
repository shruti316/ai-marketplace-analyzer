import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { BarcodeQrPanel } from '../components/vision/BarcodeQrPanel';

describe('Stage 2: BarcodeQrPanel', () => {
  it('renders decoded EAN-13 valid/invalid checksum badges and QR payload', () => {
    render(
      <BarcodeQrPanel
        barcodeFindings={{
          status: 'DETECTED',
          counts: { total: 2, barcodes: 1, qr_codes: 1, ean13_valid: 1, ean13_invalid: 0 },
          items: [
            {
              code: '8901052020706',
              symbology: 'EAN_13',
              is_qr: false,
              ean13_checksum_valid: true,
              checksum_valid: true,
              bbox: [20, 20, 240, 120],
            },
            {
              code: 'https://example.com/batch/A1',
              symbology: 'QR_CODE',
              is_qr: true,
              ean13_checksum_valid: null,
              checksum_valid: null,
            },
          ],
          real_photo_validation_status: 'UNTESTED_ON_USER_REAL_PHOTOS',
          zero_penalty_applied: true,
        }}
      />
    );

    expect(screen.getByText(/Stage 2 — Barcode & QR Reader/i)).toBeTruthy();
    expect(screen.getByText('8901052020706')).toBeTruthy();
    expect(screen.getByText(/EAN-13 Checksum Valid/i)).toBeTruthy();
    expect(screen.getByText('https://example.com/batch/A1')).toBeTruthy();
  });

  it('renders UNASSESSED state with zero penalty disclosure when barcode findings absent', () => {
    render(<BarcodeQrPanel barcodeFindings={null} />);
    expect(screen.getByText(/UNASSESSED for this asset \(zero penalty applied\)/i)).toBeTruthy();
  });
});
