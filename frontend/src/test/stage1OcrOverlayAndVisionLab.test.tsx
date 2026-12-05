import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { VisionLabPage } from '../features/vision/VisionLabPage';
import { investigateService } from '../services/investigateService';

describe('Stage 1: Clickable OCR Overlays & VisionLabPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    Object.defineProperty(URL, 'createObjectURL', {
      writable: true,
      value: vi.fn(() => 'blob:mock-vision-lab'),
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      writable: true,
      value: vi.fn(),
    });
  });

  it('syncs bounding box clicks, OCR line clicks, and statutory field clicks in VisionLabPage', async () => {
    vi.spyOn(investigateService, 'inspectImage').mockResolvedValue({
      request_id: 'vl_test_1',
      processing_status: 'COMPLETED',
      image_metadata: {
        format: 'JPEG',
        width: 800,
        height: 600,
        aspect_ratio: 1.333,
        size_bytes: 2048,
      },
      quality_findings: {
        status: 'ASSESSED',
        blur_score: 142.5,
        is_sharp: true,
        mean_brightness: 165.0,
        contrast_std: 48.0,
        resolution_tier: 'STANDARD',
        quality_status: 'Sharp / Studio Quality',
        is_white_background: false,
      },
      ocr_findings: {
        status: 'ASSESSED',
        engine_status: 'SUCCESS',
        detected_text: 'MRP Rs. 250.00\nNet Qty 200 g',
        word_count: 6,
        mean_confidence: 0.96,
        extracted_mrp: 250,
        extracted_net_quantity: '200 g',
        extracted_batch_code: null,
        compliance_status: 'TEXT_EXTRACTED_SUCCESSFULLY',
        brand_alignment_status: 'UNASSESSED',
        image_dimensions: [800, 600],
        lines: [
          {
            line_id: 'ocr_0',
            text: 'MRP Rs. 250.00',
            confidence: 0.97,
            bbox: [40, 60, 220, 36],
            norm_bbox: [0.05, 0.1, 0.275, 0.06],
            polygon: [[40, 60], [260, 60], [260, 96], [40, 96]],
            norm_polygon: [[0.05, 0.1], [0.325, 0.1], [0.325, 0.16], [0.05, 0.16]],
          },
          {
            line_id: 'ocr_1',
            text: 'Net Qty 200 g',
            confidence: 0.95,
            bbox: [40, 160, 190, 34],
            norm_bbox: [0.05, 0.267, 0.238, 0.057],
            polygon: [[40, 160], [230, 160], [230, 194], [40, 194]],
            norm_polygon: [[0.05, 0.267], [0.288, 0.267], [0.288, 0.323], [0.05, 0.323]],
          },
        ],
        statutory_fields: {
          mrp: {
            field_name: 'mrp',
            normalized_value: '250.00',
            raw_extracted_text: 'MRP Rs. 250.00',
            bounding_box: [40, 60, 220, 36],
            confidence: 0.97,
          },
          net_quantity: {
            field_name: 'net_quantity',
            normalized_value: '200 g',
            raw_extracted_text: 'Net Qty 200 g',
            bounding_box: [40, 160, 190, 34],
            confidence: 0.95,
          },
        },
      },
      warnings: [],
    });

    render(<VisionLabPage />);

    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], 'label.jpg', { type: 'image/jpeg' });
    fireEvent.change(input, { target: { files: [file] } });

    const runBtn = await screen.findByRole('button', { name: /Run Inspection/i });
    fireEvent.click(runBtn);

    await waitFor(() => {
      expect(screen.getByTestId('ocr-box-0')).toBeInTheDocument();
    });

    // Click SVG overlay box 0 -> displays selected banner for line 0
    fireEvent.click(screen.getByTestId('ocr-box-0'));
    expect(screen.getByTestId('selected-ocr-banner')).toHaveTextContent('MRP Rs. 250.00');

    // Click OCR line row 1 -> updates selection banner to line 1
    fireEvent.click(screen.getByTestId('ocr-line-row-1'));
    expect(screen.getByTestId('selected-ocr-banner')).toHaveTextContent('Net Qty 200 g');

    // Click statutory MRP button -> switches selection back to line 0
    fireEvent.click(screen.getByTestId('statutory-field-mrp'));
    expect(screen.getByTestId('selected-ocr-banner')).toHaveTextContent('MRP Rs. 250.00');
  });
});
