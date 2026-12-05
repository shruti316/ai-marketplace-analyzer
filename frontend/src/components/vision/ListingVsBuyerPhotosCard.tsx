import React from 'react';
import { Camera, CheckCircle2, AlertTriangle, HelpCircle } from 'lucide-react';
import { Badge } from '../ui/Badge';
import { ListingVsBuyerPhotosResult } from '../../services/investigateService';

interface ListingVsBuyerPhotosCardProps {
  comparison?: ListingVsBuyerPhotosResult | null;
}

export const ListingVsBuyerPhotosCard: React.FC<ListingVsBuyerPhotosCardProps> = ({ comparison }) => {
  const isUnassessed = !comparison || comparison.status === 'UNASSESSED' || comparison.pairs.length === 0;
  const summary = comparison?.summary || { total: 0, consistent: 0, different: 0, cannot_tell: 0 };
  const primaryListingUrl = comparison?.pairs.find((p) => p.best_listing_image_url)?.best_listing_image_url || null;

  return (
    <div id="tech-buyer-photos" className="scroll-mt-24">
      <div className="p-5 rounded-2xl bg-[#FFFCF8] border border-[var(--line)] shadow-xs space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[var(--line)]">
          <div className="flex items-center gap-2">
            <Camera className="w-4 h-4 text-[var(--accent)]" />
            <h4 className="text-sm font-bold text-[#39322D]">
              Listing vs Buyer Photos
            </h4>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant="default" size="sm">Zero Score Penalty</Badge>
            <Badge
              variant={
                isUnassessed
                  ? 'default'
                  : summary.different > 0
                  ? 'risk-elevated'
                  : summary.consistent > 0
                  ? 'risk-low'
                  : 'risk-moderate'
              }
              size="sm"
            >
              {isUnassessed
                ? 'UNASSESSED'
                : `${summary.consistent} Consistent · ${summary.different} Different · ${summary.cannot_tell} Cannot Tell`}
            </Badge>
          </div>
        </div>

        {isUnassessed ? (
          <div className="p-3 rounded-xl bg-[var(--canvas)] border border-dashed border-[var(--line)] text-xs text-[#51463E] flex items-center gap-2">
            <HelpCircle className="w-4 h-4 text-[var(--accent)] shrink-0" />
            <span>
              {comparison?.note || 'No buyer review photos provided or captured (UNASSESSED, zero penalty applied).'}
            </span>
          </div>
        ) : (
          <div className="space-y-3">
            {/* Compact Reference Strip (1 thumbnail instead of repeating per card) */}
            <div className="flex flex-wrap items-center justify-between gap-3 p-2.5 rounded-xl bg-[#F8F4EE] border border-[#E8DED3] text-xs">
              <div className="flex items-center gap-2.5">
                {primaryListingUrl && (
                  <img
                    src={primaryListingUrl}
                    alt="Listing reference thumbnail"
                    className="h-11 w-11 rounded-lg object-contain bg-white border border-[#E8DED3] p-0.5 shrink-0"
                  />
                )}
                <div>
                  <div className="font-semibold text-[#39322D] text-[11px]">
                    Compared {summary.total} buyer photo(s) against listing gallery
                  </div>
                  <div className="text-[10px] font-mono text-[#6F635B]">
                    CLIP + GrabCut foreground CIELAB (thresholds provisional)
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-3 font-mono text-[11px]">
                <span className="text-[#2F6A47] font-bold">{summary.consistent} Consistent</span>
                <span className="text-[#B44032] font-bold">{summary.different} Different</span>
                <span className="text-[#6F635B] font-bold">{summary.cannot_tell} Cannot Tell</span>
              </div>
            </div>

            {/* Compact Multi-Column Buyer Photo Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {comparison!.pairs.map((pair) => {
                const badgeVar =
                  pair.verdict === 'CONSISTENT'
                    ? 'risk-low'
                    : pair.verdict === 'DIFFERENT'
                    ? 'risk-elevated'
                    : 'risk-moderate';
                const labelText =
                  pair.target_source === 'UPLOADED_PHOTO'
                    ? `Uploaded #${pair.target_index + 1}`
                    : pair.target_source === 'URL_REVIEW_PHOTO'
                    ? `Review #${pair.target_index + 1}`
                    : `Buyer #${pair.target_index + 1}`;

                return (
                  <div
                    key={pair.target_index}
                    className="p-2.5 rounded-xl bg-[#F8F4EE] border border-[#E8DED3] flex flex-col justify-between gap-2 text-xs"
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="font-mono text-[10px] font-semibold text-[#39322D] truncate">
                        {labelText}
                      </span>
                      <Badge variant={badgeVar} size="sm">
                        <span className="inline-flex items-center gap-1 text-[10px]">
                          {pair.verdict === 'CONSISTENT' ? (
                            <CheckCircle2 className="w-3 h-3" />
                          ) : pair.verdict === 'DIFFERENT' ? (
                            <AlertTriangle className="w-3 h-3" />
                          ) : (
                            <HelpCircle className="w-3 h-3" />
                          )}
                          {pair.verdict}
                        </span>
                      </Badge>
                    </div>

                    <div className="flex items-center gap-2">
                      {pair.target_image_url ? (
                        <img
                          src={pair.target_image_url}
                          alt={`Buyer review photo ${pair.target_index + 1}`}
                          className="h-20 w-20 rounded-lg object-cover bg-white border border-[#E8DED3] shrink-0"
                        />
                      ) : (
                        <div className="h-20 w-20 rounded-lg bg-white border border-[#E8DED3] flex items-center justify-center text-[10px] text-[#6F635B] shrink-0">
                          Unavailable
                        </div>
                      )}
                      <div className="min-w-0 space-y-1">
                        <div className="font-mono text-[10px] text-[#39322D]">
                          CLIP:{' '}
                          {typeof pair.clip_similarity === 'number'
                            ? `${Math.round(pair.clip_similarity * 100)}%`
                            : 'N/A'}
                          {' · ΔE: '}
                          {typeof pair.foreground_color_diff === 'number'
                            ? pair.foreground_color_diff.toFixed(1)
                            : 'UNASSESSED'}
                        </div>
                        <p className="text-[11px] text-[#51463E] leading-snug line-clamp-3" title={pair.reason}>
                          {pair.reason}
                        </p>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
