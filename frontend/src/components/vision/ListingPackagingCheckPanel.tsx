import React from 'react';
import { Scale, CheckCircle2, AlertTriangle, HelpCircle } from 'lucide-react';
import { Badge } from '../ui/Badge';
import { ListingPackagingConflicts } from '../../services/investigateService';

interface ListingPackagingCheckPanelProps {
  conflicts?: ListingPackagingConflicts | null;
}

const renderCheckValue = (assessed: boolean | undefined, trueLabel: string, falseLabel?: string) => {
  if (!assessed) return 'UNASSESSED (Zero Penalty)';
  return falseLabel ? trueLabel : trueLabel;
};

export const ListingPackagingCheckPanel: React.FC<ListingPackagingCheckPanelProps> = ({ conflicts }) => {
  const isUnassessed = !conflicts;
  const hasConflicts = Boolean(conflicts && conflicts.conflicts_count > 0);
  const mrpConfPct =
    typeof conflicts?.mrp_read_confidence === 'number'
      ? `${Math.round(conflicts.mrp_read_confidence * 100)}%`
      : 'UNASSESSED';

  return (
    <div className="p-5 sm:p-6 rounded-2xl bg-[#FFFCF8] border border-[#E8DED3] shadow-xs space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Scale className="w-4 h-4 text-[#7A5448]" />
          <h3 className="text-sm font-bold text-[#39322D]">
            Stage 4 — Listing vs Printed Label Check
          </h3>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="default" size="sm">Zero Penalty Missing</Badge>
          <Badge
            variant={isUnassessed ? 'default' : hasConflicts ? 'risk-elevated' : 'risk-low'}
            size="sm"
          >
            {isUnassessed
              ? 'UNASSESSED'
              : hasConflicts
              ? `${conflicts!.conflicts_count} Discrepancy`
              : 'No Discrepancies'}
          </Badge>
        </div>
      </div>

      {isUnassessed ? (
        <div className="p-3 rounded-xl bg-[#F8F4EE] border border-[#E8DED3] text-xs text-[#6F635B] flex items-center gap-2">
          <HelpCircle className="w-4 h-4 shrink-0 text-[#7A5448]" />
          <span>
            Listing-vs-packaging comparison is UNASSESSED (missing OCR or listing reference values impose zero penalty).
          </span>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="p-3 rounded-xl bg-[#F8F4EE] border border-[#E8DED3]">
              <div className="font-mono text-[11px] text-[#6F635B]">Listing vs Pack MRP</div>
              <div className="font-bold text-[#39322D] mt-0.5">
                {conflicts.field_statuses?.mrp === 'ASSESSED' || conflicts.mrp_status === 'AMBIGUOUS_OCR_MRP'
                  ? conflicts.mrp_status
                  : renderCheckValue(false, '')}
              </div>
              <div className="text-[11px] text-[#6F635B] mt-0.5">
                MRP conf: {mrpConfPct} ({conflicts.mrp_high_confidence ? 'High Conf' : 'Gated/Unverified'})
              </div>
            </div>

            <div className="p-3 rounded-xl bg-[#F8F4EE] border border-[#E8DED3]">
              <div className="font-mono text-[11px] text-[#6F635B]">Selling Price &gt; Pack MRP</div>
              <div className="font-bold text-[#39322D] mt-0.5">
                {conflicts.observed_price_exceeds_printed_mrp === true
                  ? 'EXCEEDS PRINTED MRP'
                  : conflicts.observed_price_exceeds_printed_mrp === false
                  ? 'WITHIN PRINTED MRP'
                  : 'UNASSESSED (Zero Penalty)'}
              </div>
              <div className="text-[11px] text-[#6F635B] mt-0.5">Strict check (no 2% tolerance)</div>
            </div>

            <div className="p-3 rounded-xl bg-[#F8F4EE] border border-[#E8DED3]">
              <div className="font-mono text-[11px] text-[#6F635B]">Net Quantity</div>
              <div className="font-bold text-[#39322D] mt-0.5">
                {conflicts.net_quantity_status !== 'UNVERIFIABLE'
                  ? conflicts.net_quantity_status
                  : 'UNASSESSED (Zero Penalty)'}
              </div>
            </div>

            <div className="p-3 rounded-xl bg-[#F8F4EE] border border-[#E8DED3]">
              <div className="font-mono text-[11px] text-[#6F635B]">Brand vs Pack Entity</div>
              <div className="font-bold text-[#39322D] mt-0.5">
                {conflicts.brand_relation_status !== 'UNVERIFIABLE'
                  ? conflicts.brand_relation_status
                  : 'UNASSESSED (Zero Penalty)'}
              </div>
            </div>
          </div>

          {conflicts.summary_notes.length > 0 ? (
            <div className="p-3.5 rounded-xl bg-[var(--bad-bg)] border border-[var(--bad)]/25 space-y-1 text-xs text-[var(--bad-ink)]">
              {conflicts.summary_notes.map((note, idx) => (
                <div key={idx} className="flex items-start gap-2">
                  <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                  <span>{note}</span>
                </div>
              ))}
            </div>
          ) : (
            <div className="p-3 rounded-xl bg-[var(--good-bg)] border border-[var(--good)]/20 text-xs text-[var(--good-ink)] flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>No high-confidence listing vs printed label discrepancies flagged.</span>
            </div>
          )}
        </>
      )}
    </div>
  );
};
