import React from 'react';
import { GitCompare, Loader2, HelpCircle } from 'lucide-react';
import { Badge } from '../ui/Badge';
import { VisualComparisonResult } from '../../services/comparisonService';
import { formatCurrencyINR } from '../../lib/utils';

interface BrandVsMarketplaceVisualCardProps {
  visual?: VisualComparisonResult | null;
  isLoading?: boolean;
}

export const BrandVsMarketplaceVisualCard: React.FC<BrandVsMarketplaceVisualCardProps> = ({
  visual,
  isLoading = false,
}) => {
  if (!visual && !isLoading) return null;

  if (isLoading) {
    return (
      <div className="p-6 rounded-[24px] bg-[#FFFCF8] border border-[rgba(184,169,154,0.35)] shadow-xs flex items-center gap-3 text-xs text-[#6F635B]">
        <Loader2 className="w-4 h-4 animate-spin text-[#7A5448]" />
        <span>Comparing Brand-Site vs Marketplace product photos (CLIP similarity, foreground colour &amp; sharpness)...</span>
      </div>
    );
  }

  if (!visual) return null;

  const normalizedVerdict = String(visual.verdict || '').toLowerCase();
  const isUnassessed =
    visual.status === 'UNASSESSED' ||
    normalizedVerdict === 'unassessed' ||
    normalizedVerdict === 'insufficient evidence';
  const verdictBadge =
    normalizedVerdict === 'consistent'
      ? 'risk-low'
      : normalizedVerdict === 'different' || normalizedVerdict === 'visual mismatch'
      ? 'risk-elevated'
      : isUnassessed
      ? 'default'
      : 'risk-moderate';

  const sides = [
    { label: 'Brand-Site Product', side: visual.brand_product },
    { label: 'Marketplace Product', side: visual.marketplace_product },
  ];

  return (
    <div className="p-6 sm:p-7 rounded-[24px] bg-[#FFFCF8] border border-[rgba(184,169,154,0.35)] shadow-[0_8px_24px_rgba(57,50,45,0.06)] space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E8DED3]">
        <div className="flex items-center gap-2">
          <GitCompare className="w-4 h-4 text-[#7A5448]" />
          <h3 className="text-base font-bold text-[#39322D] font-heading">
            Brand Site vs Marketplace Visual Comparison
          </h3>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant="default" size="sm">Zero Score Penalty</Badge>
          <Badge variant={verdictBadge} size="sm">{visual.verdict}</Badge>
        </div>
      </div>

      {/* 4 Summary Metrics */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
        <div className="p-3 rounded-xl bg-[#F8F4EE] border border-[#E8DED3]">
          <div className="font-mono text-[10px] text-[#6F635B]">CLIP Similarity</div>
          <div className="font-bold text-[#39322D] mt-0.5">
            {visual.clip_similarity_pct !== null ? `${visual.clip_similarity_pct}%` : 'UNASSESSED'}
          </div>
        </div>
        <div className="p-3 rounded-xl bg-[#F8F4EE] border border-[#E8DED3]">
          <div className="font-mono text-[10px] text-[#6F635B]">Colour Difference (ΔE)</div>
          <div className="font-bold text-[#39322D] mt-0.5">
            {visual.foreground_color_diff !== null ? visual.foreground_color_diff.toFixed(1) : 'UNASSESSED'}
          </div>
        </div>
        <div className="p-3 rounded-xl bg-[#F8F4EE] border border-[#E8DED3]">
          <div className="font-mono text-[10px] text-[#6F635B]">Photo Count (Brand / Mkt)</div>
          <div className="font-bold text-[#39322D] mt-0.5">
            {visual.brand_product.photo_count} / {visual.marketplace_product.photo_count}
          </div>
        </div>
        <div className="p-3 rounded-xl bg-[#F8F4EE] border border-[#E8DED3]">
          <div className="font-mono text-[10px] text-[#6F635B]">Price Difference</div>
          <div className="font-bold text-[#39322D] mt-0.5">
            {visual.price_difference_inr !== null
              ? `${visual.price_difference_inr >= 0 ? '+' : ''}${formatCurrencyINR(visual.price_difference_inr)}`
              : 'UNASSESSED'}
          </div>
        </div>
      </div>

      {/* Side-by-Side Brand vs Marketplace Photos, Sharpness, Count, Price */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {sides.map(({ label, side }) => (
          <div key={label} className="p-4 rounded-2xl bg-[#F8F4EE] border border-[#E8DED3] space-y-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[11px] font-bold uppercase text-[#7A5448]">{label}</span>
              <Badge variant="default" size="sm">{side.marketplace}</Badge>
            </div>
            <div className="font-semibold text-[#39322D] truncate">{side.title}</div>

            <div className="rounded-xl bg-white border border-[#E8DED3] p-2">
              {side.photos.length > 0 ? (
                <div className="grid grid-cols-3 gap-2">
                  {side.photos.slice(0, 3).map((src, i) => (
                    <img
                      key={i}
                      src={src}
                      alt={`${label} photo ${i + 1}`}
                      className="h-24 w-full object-contain rounded bg-[#FFFCF8]"
                    />
                  ))}
                </div>
              ) : (
                <div className="h-24 flex items-center justify-center gap-1.5 text-[11px] text-[#6F635B]">
                  <HelpCircle className="w-3.5 h-3.5" />
                  <span>No photos (UNASSESSED)</span>
                </div>
              )}
            </div>

            <div className="grid grid-cols-3 gap-2 pt-1 text-[11px]">
              <div>
                <span className="text-[#6F635B] block font-mono text-[10px]">Sharpness (800px)</span>
                <strong className="text-[#39322D]">
                  {side.sharpness_score !== null ? side.sharpness_score.toFixed(1) : 'UNASSESSED'}
                </strong>
              </div>
              <div>
                <span className="text-[#6F635B] block font-mono text-[10px]">Photo Count</span>
                <strong className="text-[#39322D]">{side.photo_count}</strong>
              </div>
              <div>
                <span className="text-[#6F635B] block font-mono text-[10px]">Price</span>
                <strong className="text-[#39322D]">
                  {side.price_inr !== null ? formatCurrencyINR(side.price_inr) : 'UNASSESSED'}
                </strong>
              </div>
            </div>
          </div>
        ))}
      </div>

      <p className="text-xs text-[#51463E] leading-relaxed">{visual.reason}</p>
    </div>
  );
};
