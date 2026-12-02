import React from 'react';
import type { ProductIntelligenceReport } from '../services/investigateService';

/**
 * Strips heavy HTML strings while preserving full multi-section report evidence
 * so the backend AI Assistant can answer arbitrary questions accurately.
 */
export function buildCompactReportContext(report: ProductIntelligenceReport): Record<string, any> {
  return {
    investigation_id: report.investigation_id,
    canonical_product_id: (report as any).canonical_product_id || (report.summary as any)?.canonical_product_id,
    summary: report.summary,
    five_dimension_trust: report.five_dimension_trust,
    section_1_overview: report.section_1_overview,
    section_2_website_trust: report.section_2_website_trust,
    section_3_seller_trust: report.section_3_seller_trust,
    section_4_multimodal_evidence: report.section_4_multimodal_evidence,
    section_5_review_intelligence: {
      ...report.section_5_review_intelligence,
      sample_reviews: (report.section_5_review_intelligence?.sample_reviews || []).slice(0, 5),
    },
    section_6_visual_packaging: report.section_6_visual_packaging,
    section_7_price_comparison: report.section_7_price_comparison,
    section_8_competing_products: report.section_8_competing_products,
    section_9_buying_recommendation: report.section_9_buying_recommendation,
  };
}

function renderInlineSegments(text: string): React.ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-[#2A231E]">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={idx}
          className="px-1.5 py-0.5 rounded bg-[#EFE7DE] text-[#5C3A21] font-mono text-[11px]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

export const FormattedMarkdownText: React.FC<{ content: string; className?: string }> = ({
  content,
  className = '',
}) => {
  const lines = content.split('\n');
  const blocks: Array<{ type: 'bullets' | 'para'; items: string[] }> = [];

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    const isBullet = trimmed.startsWith('• ') || trimmed.startsWith('- ') || trimmed.startsWith('* ');
    if (isBullet) {
      const bulletText = trimmed.replace(/^[•\-*]\s+/, '');
      const last = blocks[blocks.length - 1];
      if (last && last.type === 'bullets') {
        last.items.push(bulletText);
      } else {
        blocks.push({ type: 'bullets', items: [bulletText] });
      }
    } else {
      blocks.push({ type: 'para', items: [trimmed] });
    }
  }

  return (
    <div className={`space-y-2 ${className}`}>
      {blocks.map((block, bIdx) =>
        block.type === 'bullets' ? (
          <ul key={bIdx} className="space-y-1.5 pl-4 list-disc marker:text-[var(--accent)]">
            {block.items.map((item, iIdx) => (
              <li key={iIdx} className="text-xs sm:text-sm text-[#39322D] leading-relaxed">
                {renderInlineSegments(item)}
              </li>
            ))}
          </ul>
        ) : (
          <p key={bIdx} className="text-xs sm:text-sm text-[#39322D] leading-relaxed font-medium">
            {renderInlineSegments(block.items[0])}
          </p>
        )
      )}
    </div>
  );
};
