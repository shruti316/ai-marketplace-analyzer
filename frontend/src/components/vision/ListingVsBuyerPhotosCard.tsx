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

  return (
    <div id="tech-buyer-photos" className="space-y-3 scroll-mt-24">
      <div className="p-6 rounded-2xl bg-[#FFFCF8] border border-[var(--line)] shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--line)]">
          <div className="flex items-center gap-2">
            <Camera className="w-4 h-4 text-[var(--accent)]" />
            <h4 className="text-sm font-bold text-[#39322D]">
              Listing vs Buyer Photos
            </h4>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant="default" size="sm">Zero Score Penalty</Badge>
            <Badge variant="default" size="sm">Provisional Thresholds</Badge>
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
          <div className="p-4 rounded-xl bg-[var(--canvas)] border border-dashed border-[var(--line)] text-xs text-[#51463E] flex items-center gap-2.5">
            <HelpCircle className="w-4 h-4 text-[var(--accent)] shrink-0" />
            <span>
              {comparison?.note || 'No buyer review photos provided or captured (UNASSESSED, zero penalty applied).'}
            </span>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
              <div className="p-2.5 rounded-xl bg-[#F8F4EE] border border-[#E8DED3]">
                <span className="font-mono text-[10px] text-[#6F635B]">Pairs Checked</span>
                <div className="font-bold text-[#39322D] mt-0.5">{summary.total}</div>
              </div>
              <div className="p-2.5 rounded-xl bg-[#F8F4EE] border border-[#E8DED3]">
                <span className="font-mono text-[10px] text-[#6F635B]">CONSISTENT</span>
                <div className="font-bold text-[#2F6A47] mt-0.5">{summary.consistent}</div>
              </div>
              <div className="p-2.5 rounded-xl bg-[#F8F4EE] border border-[#E8DED3]">
                <span className="font-mono text-[10px] text-[#6F635B]">DIFFERENT</span>
                <div className="font-bold text-[#B44032] mt-0.5">{summary.different}</div>
              </div>
              <div className="p-2.5 rounded-xl bg-[#F8F4EE] border border-[#E8DED3]">
                <span className="font-mono text-[10px] text-[#6F635B]">CANNOT TELL</span>
                <div className="font-bold text-[#6F635B] mt-0.5">{summary.cannot_tell}</div>
              </div>
            </div>

            <div className="space-y-3">
              {comparison!.pairs.map((pair) => {
                const badgeVar =
                  pair.verdict === 'CONSISTENT'
                    ? 'risk-low'
                    : pair.verdict === 'DIFFERENT'
                    ? 'risk-elevated'
                    : 'risk-moderate';
                return (
                  <div
                    key={pair.target_index}
                    className="p-4 rounded-xl bg-[#F8F4EE] border border-[#E8DED3] space-y-3 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-[#39322D] font-semibold">
                        <span>
                          {pair.target_source === 'UPLOADED_PHOTO'
                            ? `Uploaded Photo #${pair.target_index + 1}`
                            : pair.target_source === 'URL_REVIEW_PHOTO'
                            ? `Page Review Photo #${pair.target_index + 1}`
                            : `Buyer Photo #${pair.target_index + 1}`}
                        </span>
                        <span>·</span>
                        <span>
                          CLIP Sim:{' '}
                          {typeof pair.clip_similarity === 'number'
                            ? `${Math.round(pair.clip_similarity * 100)}%`
                            : 'UNASSESSED'}
                        </span>
                        <span>·</span>
                        <span>
                          Colour ΔE:{' '}
                          {typeof pair.foreground_color_diff === 'number'
                            ? pair.foreground_color_diff.toFixed(1)
                            : 'UNASSESSED'}
                        </span>
                      </div>
                      <Badge variant={badgeVar} size="sm">
                        <span className="inline-flex items-center gap-1">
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

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="rounded-lg bg-white border border-[#E8DED3] p-2 space-y-1.5">
                        <div className="text-[10px] font-mono uppercase text-[#6F635B]">Listing Photo</div>
                        {pair.best_listing_image_url ? (
                          <img
                            src={pair.best_listing_image_url}
                            alt="Best matching listing photo"
                            className="h-36 w-full object-contain rounded bg-[#FFFCF8]"
                          />
                        ) : (
                          <div className="h-36 flex items-center justify-center text-[11px] text-[#6F635B]">
                            Unavailable
                          </div>
                        )}
                      </div>
                      <div className="rounded-lg bg-white border border-[#E8DED3] p-2 space-y-1.5">
                        <div className="text-[10px] font-mono uppercase text-[#6F635B]">
                          {pair.target_source === 'UPLOADED_PHOTO' ? 'Uploaded Photo' : 'Buyer Review Photo'}
                        </div>
                        {pair.target_image_url ? (
                          <img
                            src={pair.target_image_url}
                            alt={`Buyer review photo ${pair.target_index + 1}`}
                            className="h-36 w-full object-contain rounded bg-[#FFFCF8]"
                          />
                        ) : (
                          <div className="h-36 flex items-center justify-center text-[11px] text-[#6F635B]">
                            Unavailable
                          </div>
                        )}
                      </div>
                    </div>

                    <p className="text-[11px] text-[#51463E] leading-relaxed">{pair.reason}</p>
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
