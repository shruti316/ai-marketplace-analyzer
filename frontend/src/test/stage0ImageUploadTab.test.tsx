import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ImageUploadTab } from '../features/investigation/ImageUploadTab';
import { investigateService } from '../services/investigateService';

describe('ImageUploadTab Stage 0 null-safe UNASSESSED rendering', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    Object.defineProperty(URL, 'createObjectURL', {
      writable: true,
      value: vi.fn(() => 'blob:mock-preview'),
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      writable: true,
      value: vi.fn(),
    });
  });

  it('renders UNASSESSED cleanly without crashing when backend returns null metrics', async () => {
    vi.spyOn(investigateService, 'inspectImage').mockResolvedValue({
      request_id: 'req_unassessed_1',
      processing_status: 'UNASSESSED',
      image_metadata: {
        format: null,
        width: null,
        height: null,
        aspect_ratio: null,
        size_bytes: 128,
      },
      quality_findings: {
        status: 'UNASSESSED',
        blur_score: null,
        is_sharp: null,
        mean_brightness: null,
        contrast_std: null,
        resolution_tier: 'UNASSESSED',
        quality_status: 'UNASSESSED',
        is_white_background: null,
      },
      ocr_findings: {
        status: 'UNASSESSED',
        engine_status: 'UNASSESSED',
        detected_text: null,
        word_count: null,
        extracted_mrp: null,
        extracted_net_quantity: null,
        extracted_batch_code: null,
        brand_alignment_status: 'UNASSESSED',
      },
      warnings: ['Vision engine unavailable; returned UNASSESSED.'],
    });

    render(<ImageUploadTab />);

    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    expect(input).toBeTruthy();

    const file = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'sample.png', { type: 'image/png' });
    fireEvent.change(input, { target: { files: [file] } });

    const inspectBtn = await screen.findByRole('button', { name: /Inspect Image Evidence/i });
    fireEvent.click(inspectBtn);

    await waitFor(() => {
      expect(screen.getByText('Live Visual & Packaging Findings')).toBeInTheDocument();
    });

    expect(screen.getAllByText('UNASSESSED').length).toBeGreaterThanOrEqual(4);
    expect(screen.getByText('Vision engine unavailable; returned UNASSESSED.')).toBeInTheDocument();
  });
});
