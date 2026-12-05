import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QualityGatePanel } from '../components/vision/QualityGatePanel';

describe('Stage 3: QualityGatePanel', () => {
  it('displays FAIL gate metrics and retake advice cleanly', () => {
    render(
      <QualityGatePanel
        gate={{
          gate_status: 'FAIL',
          blur_score_fixed_800: 41.2,
          blur_eval_width: 800,
          blur_status: 'FAIL',
          glare_pct: 2.35,
          glare_hotspot_count: 1,
          glare_status: 'WARN',
          resolution_min_side_px: 720,
          resolution_status: 'PASS',
          issues: ['BLURRY_IMAGE', 'SPECULAR_GLARE_DETECTED'],
          retake_advice: [
            'Hold the camera steady and tap the label text to focus.',
            'Tilt the package away from overhead light to reduce glare.',
          ],
          thresholds_status: 'PROVISIONAL_PENDING_USER_CALIBRATION',
        }}
      />
    );

    expect(screen.getByTestId('quality-gate-status')).toHaveTextContent('FAIL');
    expect(screen.getByText('41.2')).toBeInTheDocument();
    expect(screen.getByText(/2\.35% \(1 spots\)/)).toBeInTheDocument();
    expect(screen.getByTestId('retake-advice-box')).toBeInTheDocument();
    expect(screen.getByText(/Hold the camera steady/)).toBeInTheDocument();
  });

  it('renders UNASSESSED cleanly when gate is missing', () => {
    render(<QualityGatePanel gate={null} />);
    expect(screen.getByTestId('quality-gate-status')).toHaveTextContent('UNASSESSED');
    expect(screen.queryByTestId('retake-advice-box')).not.toBeInTheDocument();
  });
});
