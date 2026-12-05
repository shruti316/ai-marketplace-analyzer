import React from 'react';
import { AlertTriangle, CheckCircle2, Camera, ShieldAlert } from 'lucide-react';
import { Badge } from '../ui/Badge';
import { ImageQualityGate } from '../../services/investigateService';

export interface QualityGatePanelProps {
  gate?: ImageQualityGate | null;
}

function mapBadgeVariant(status?: string): 'risk-low' | 'risk-moderate' | 'risk-elevated' | 'default' {
  if (status === 'PASS') return 'risk-low';
  if (status === 'WARN') return 'risk-moderate';
  if (status === 'FAIL') return 'risk-elevated';
  return 'default';
}

export const QualityGatePanel: React.FC<QualityGatePanelProps> = ({ gate }) => {
  const status = gate?.gate_status || 'UNASSESSED';

  return (
    <div
      data-testid="quality-gate-panel"
      className="rounded-2xl bg-[#FFFCF8] border border-[#E8DED3] p-4 sm:p-5 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E8DED3]">
        <div className="flex items-center gap-2 text-xs font-bold text-[#39322D] uppercase tracking-wider">
          {status === 'PASS' ? (
            <CheckCircle2 className="w-4 h-4 text-[#5B7D65]" />
          ) : status === 'FAIL' ? (
            <ShieldAlert className="w-4 h-4 text-[#B65D4F]" />
          ) : (
            <Camera className="w-4 h-4 text-[#7A5448]" />
          )}
          <span>Stage 3 — Image Quality Gate</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[10px] font-mono text-[#6F635B]">
            Provisional thresholds
          </span>
          <Badge variant={mapBadgeVariant(status)} size="sm" data-testid="quality-gate-status">
            {status}
          </Badge>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
        <div className="p-3 rounded-xl bg-[#F8F4EE] border border-[#E8DED3] flex items-center justify-between gap-2">
          <div>
            <div className="font-mono text-[11px] text-[#6F635B]">
              Blur ({gate?.blur_eval_width ?? 800}px width)
            </div>
            <div className="font-bold text-[#39322D] mt-0.5">
              {typeof gate?.blur_score_fixed_800 === 'number'
                ? gate.blur_score_fixed_800.toFixed(1)
                : 'UNASSESSED'}
            </div>
          </div>
          <Badge variant={mapBadgeVariant(gate?.blur_status)} size="sm">
            {gate?.blur_status || 'UNASSESSED'}
          </Badge>
        </div>

        <div className="p-3 rounded-xl bg-[#F8F4EE] border border-[#E8DED3] flex items-center justify-between gap-2">
          <div>
            <div className="font-mono text-[11px] text-[#6F635B]">Specular Glare</div>
            <div className="font-bold text-[#39322D] mt-0.5">
              {typeof gate?.glare_pct === 'number'
                ? `${gate.glare_pct.toFixed(2)}% (${gate.glare_hotspot_count ?? 0} spots)`
                : 'UNASSESSED'}
            </div>
          </div>
          <Badge variant={mapBadgeVariant(gate?.glare_status)} size="sm">
            {gate?.glare_status || 'UNASSESSED'}
          </Badge>
        </div>

        <div className="p-3 rounded-xl bg-[#F8F4EE] border border-[#E8DED3] flex items-center justify-between gap-2">
          <div>
            <div className="font-mono text-[11px] text-[#6F635B]">Min Resolution</div>
            <div className="font-bold text-[#39322D] mt-0.5">
              {typeof gate?.resolution_min_side_px === 'number'
                ? `${gate.resolution_min_side_px}px`
                : 'UNASSESSED'}
            </div>
          </div>
          <Badge variant={mapBadgeVariant(gate?.resolution_status)} size="sm">
            {gate?.resolution_status || 'UNASSESSED'}
          </Badge>
        </div>
      </div>

      {gate && gate.retake_advice && gate.retake_advice.length > 0 && (
        <div
          data-testid="retake-advice-box"
          className="p-3.5 rounded-xl bg-[#FDF6EA] border border-[#B88641]/35 text-xs text-[#51463E] space-y-1.5"
        >
          <div className="flex items-center gap-1.5 font-semibold text-[#39322D]">
            <AlertTriangle className="w-4 h-4 text-[#B88641]" />
            <span>Retake Advice</span>
          </div>
          <ul className="list-disc pl-5 space-y-1">
            {gate.retake_advice.map((tip, i) => (
              <li key={i}>{tip}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};
