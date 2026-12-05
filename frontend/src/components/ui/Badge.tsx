import React from 'react';
import { cn } from '../../lib/utils';
import { RiskTier } from '../../types/trust';

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: 'default' | 'teal' | 'navy' | 'sage' | 'lavender' | 'risk-low' | 'risk-moderate' | 'risk-elevated' | 'risk-sparse';
  size?: 'sm' | 'md';
}

export const Badge = React.forwardRef<HTMLSpanElement, BadgeProps>(
  ({ className, variant = 'default', size = 'md', children, ...props }, ref) => {
    const variants = {
      default: 'bg-[#EADDE0]/70 text-[#51463E] border-[#DDD0D3]',
      teal: 'bg-[#DCE3D8] text-[#35543E] border-[#C1D0BC]',
      navy: 'bg-[#F1E8DD] text-[#39322D] border-[#E8DCD0]',
      sage: 'bg-[#DCE3D8] text-[#35543E] border-[#C1D0BC]',
      lavender: 'bg-[#EADDE0]/70 text-[#51463E] border-[#DDD0D3]',
      'risk-low': 'bg-[#DCE3D8] text-[#35543E] border-[#C1D0BC]',
      'risk-moderate': 'bg-[#F5E9D3] text-[#7F531D] border-[#E5CFA8]',
      'risk-elevated': 'bg-[#F4DFDB] text-[#8E3D31] border-[#E0BFB8]',
      'risk-sparse': 'bg-[#EFE7DF] text-[#51463E] border-[#E8DCD0]',
    };

    const sizes = {
      sm: 'text-[11px] font-semibold px-2 py-0.5 rounded-md border',
      md: 'text-xs font-semibold px-2.5 py-1 rounded-lg border',
    };

    return (
      <span
        ref={ref}
        className={cn('inline-flex items-center gap-1.5 font-medium tracking-wide', variants[variant], sizes[size], className)}
        {...props}
      >
        {children}
      </span>
    );
  }
);

Badge.displayName = 'Badge';

export function getRiskTierBadge(tier: RiskTier | string | undefined): { variant: BadgeProps['variant']; label: string } {
  switch (tier) {
    case 'LOW_OBSERVED_ANOMALY':
      return { variant: 'risk-low', label: 'Low Observed Anomaly' };
    case 'MODERATE_SINGLE_MODALITY_ANOMALY':
      return { variant: 'risk-moderate', label: 'Moderate Anomaly' };
    case 'ELEVATED_MULTIMODAL_ANOMALY':
      return { variant: 'risk-elevated', label: 'Elevated Anomaly' };
    case 'UNASSESSED_SPARSE_DATA':
    default:
      return { variant: 'risk-sparse', label: 'Sparse / Unassessed' };
  }
}
