import React, { useMemo, useState } from 'react';
import { OcrBoundingLine } from '../../services/investigateService';
import { FileText, ScanText } from 'lucide-react';

export interface OcrOverlayViewerProps {
  imageSrc: string;
  lines: OcrBoundingLine[];
  imageDimensions?: [number, number] | null;
  statutoryFields?: Record<string, any> | null;
  selectedIndex?: number | null;
  onSelectLine?: (index: number | null) => void;
  title?: string;
}

const STATUTORY_LABELS: Record<string, string> = {
  brand_name: 'Brand Name',
  product_name: 'Product Name',
  mrp: 'MRP',
  net_quantity: 'Net Quantity',
  batch_number: 'Batch / Lot Code',
  mfg_or_pkd_date: 'Mfg / Packing Date',
  expiry_or_best_before: 'Expiry Date',
  expiry_date: 'Expiry Date',
  manufacturer: 'Manufacturer',
  packer: 'Packer',
  importer: 'Importer',
  country_of_origin: 'Country of Origin',
  licence_registrations: 'Licences',
  sku_or_model: 'SKU / Model',
};

function findMatchingLineIndex(
  fieldObj: any,
  lines: OcrBoundingLine[]
): number | null {
  if (!fieldObj || lines.length === 0) return null;
  const fBox = Array.isArray(fieldObj.bounding_box) ? fieldObj.bounding_box : null;
  if (fBox && fBox.length === 4) {
    let bestIdx: number | null = null;
    let bestDist = Infinity;
    for (let i = 0; i < lines.length; i++) {
      const lb = lines[i].bbox;
      if (!lb || lb.length !== 4) continue;
      const dist = Math.hypot(lb[0] - fBox[0], lb[1] - fBox[1]);
      if (dist < bestDist && dist <= 18) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    if (bestIdx !== null) return bestIdx;
  }
  const needle = String(fieldObj.raw_extracted_text || fieldObj.normalized_value || '')
    .trim()
    .toLowerCase();
  if (!needle) return null;
  const idx = lines.findIndex((l) => l.text.toLowerCase().includes(needle) || needle.includes(l.text.toLowerCase()));
  return idx >= 0 ? idx : null;
}

export const OcrOverlayViewer: React.FC<OcrOverlayViewerProps> = ({
  imageSrc,
  lines,
  imageDimensions,
  statutoryFields,
  selectedIndex: controlledIndex,
  onSelectLine,
  title = 'OCR Bounding Box Overlay',
}) => {
  const [internalIndex, setInternalIndex] = useState<number | null>(null);
  const [naturalDims, setNaturalDims] = useState<[number, number] | null>(null);
  const [showBoxes, setShowBoxes] = useState<boolean>(true);

  const activeIndex = controlledIndex !== undefined ? controlledIndex : internalIndex;
  const handleSelect = (idx: number | null) => {
    if (onSelectLine) {
      onSelectLine(idx);
    } else {
      setInternalIndex(idx);
    }
  };

  const viewDims = useMemo<[number, number]>(() => {
    if (imageDimensions && imageDimensions[0] > 0 && imageDimensions[1] > 0) {
      return [imageDimensions[0], imageDimensions[1]];
    }
    if (naturalDims && naturalDims[0] > 0 && naturalDims[1] > 0) {
      return naturalDims;
    }
    return [1000, 1000];
  }, [imageDimensions, naturalDims]);

  const fieldEntries = useMemo(() => {
    if (!statutoryFields) return [];
    return Object.entries(statutoryFields)
      .filter(([, obj]) => obj && obj.normalized_value)
      .map(([key, obj]) => ({
        key,
        label: STATUTORY_LABELS[key] || key,
        value: String(obj.normalized_value),
        confidence: typeof obj.confidence === 'number' ? obj.confidence : null,
        lineIndex: findMatchingLineIndex(obj, lines),
      }));
  }, [statutoryFields, lines]);

  const activeLine = activeIndex !== null && activeIndex >= 0 && activeIndex < lines.length ? lines[activeIndex] : null;
  const [vw, vh] = viewDims;

  return (
    <div className="rounded-2xl bg-[#FFFCF8] border border-[#E8DED3] p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E8DED3]">
        <div className="flex items-center gap-2 text-xs font-bold text-[#39322D] uppercase tracking-wider">
          <ScanText className="w-4 h-4 text-[#7A5448]" />
          <span>{title}</span>
        </div>
        <div className="flex items-center gap-2 text-[11px] font-mono text-[#6F635B]">
          <span>{lines.length} boxes detected</span>
          {lines.length > 0 && (
            <button
              type="button"
              onClick={() => setShowBoxes((v) => !v)}
              className="px-2 py-0.5 rounded bg-[#F8F4EE] border border-[#E8DED3] text-[#39322D] hover:bg-[#EFE6DB] cursor-pointer"
            >
              {showBoxes ? 'Hide Boxes' : 'Show Boxes'}
            </button>
          )}
          {activeIndex !== null && (
            <button
              type="button"
              onClick={() => handleSelect(null)}
              className="px-2 py-0.5 rounded bg-[#F8F4EE] border border-[#E8DED3] text-[#7A5448] hover:bg-[#EFE6DB]"
            >
              Clear selection
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Image Canvas with SVG Bounding Box Overlays */}
        <div className="lg:col-span-7 rounded-xl bg-[#F8F4EE] border border-[#E8DED3] overflow-hidden p-2 flex flex-col items-center">
          <div className="relative inline-block max-w-full">
            <img
              src={imageSrc}
              alt="Inspected product packaging"
              onLoad={(e) => {
                const img = e.currentTarget;
                if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                  setNaturalDims([img.naturalWidth, img.naturalHeight]);
                }
              }}
              className="max-h-[320px] w-auto max-w-full block rounded-lg select-none"
            />
            {showBoxes && lines.length > 0 && (
              <svg
                viewBox={`0 0 ${vw} ${vh}`}
                preserveAspectRatio="none"
                aria-label="OCR bounding box overlays"
                className="absolute inset-0 w-full h-full pointer-events-auto rounded-lg"
              >
                {lines.map((line, idx) => {
                  const isSelected = activeIndex === idx;
                  const polyPts =
                    Array.isArray(line.norm_polygon) && line.norm_polygon.length >= 3
                      ? line.norm_polygon.map((p) => `${p[0] * vw},${p[1] * vh}`).join(' ')
                      : Array.isArray(line.polygon) && line.polygon.length >= 3
                      ? line.polygon.map((p) => `${p[0]},${p[1]}`).join(' ')
                      : null;

                  const [bx, by, bw, bh] = line.norm_bbox
                    ? [line.norm_bbox[0] * vw, line.norm_bbox[1] * vh, line.norm_bbox[2] * vw, line.norm_bbox[3] * vh]
                    : line.bbox || [0, 0, 0, 0];

                  const stroke = isSelected ? '#5B7D65' : '#7A5448';
                  const fill = isSelected ? 'rgba(91, 125, 101, 0.24)' : 'rgba(122, 84, 72, 0.10)';
                  const strokeWidth = Math.max(1.5, Math.min(vw, vh) * (isSelected ? 0.0045 : 0.0025));

                  return polyPts ? (
                    <polygon
                      key={line.line_id || `poly-${idx}`}
                      data-testid={`ocr-box-${idx}`}
                      role="button"
                      tabIndex={0}
                      aria-label={`OCR line ${idx + 1}: ${line.text}`}
                      points={polyPts}
                      fill={fill}
                      stroke={stroke}
                      strokeWidth={strokeWidth}
                      className="cursor-pointer transition-colors"
                      onClick={() => handleSelect(idx)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          handleSelect(idx);
                        }
                      }}
                    >
                      <title>{`${line.text} (${Math.round((line.confidence || 0) * 100)}%)`}</title>
                    </polygon>
                  ) : (
                    <rect
                      key={line.line_id || `rect-${idx}`}
                      data-testid={`ocr-box-${idx}`}
                      role="button"
                      tabIndex={0}
                      aria-label={`OCR line ${idx + 1}: ${line.text}`}
                      x={bx}
                      y={by}
                      width={Math.max(1, bw)}
                      height={Math.max(1, bh)}
                      fill={fill}
                      stroke={stroke}
                      strokeWidth={strokeWidth}
                      className="cursor-pointer transition-colors"
                      onClick={() => handleSelect(idx)}
                    >
                      <title>{`${line.text} (${Math.round((line.confidence || 0) * 100)}%)`}</title>
                    </rect>
                  );
                })}
              </svg>
            )}
          </div>

          {activeLine && (
            <div
              data-testid="selected-ocr-banner"
              className="mt-2.5 px-3 py-2 rounded-lg bg-[#FFFCF8] border border-[#5B7D65]/40 text-xs flex flex-wrap items-center justify-between gap-2"
            >
              <span className="font-semibold text-[#39322D]">{activeLine.text}</span>
              <span className="font-mono text-[11px] text-[#5B7D65]">
                conf {Math.round((activeLine.confidence || 0) * 100)}% · bbox [{activeLine.bbox.join(', ')}]
              </span>
            </div>
          )}
        </div>

        {/* Statutory Fields + Clickable OCR Line List */}
        <div className="lg:col-span-5 space-y-4">
          {fieldEntries.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#6F635B]">
                <FileText className="w-3.5 h-3.5 text-[#7A5448]" />
                <span>Statutory Label Fields</span>
              </div>
              <div className="space-y-1.5">
                {fieldEntries.map((f) => {
                  const isLinkedActive = f.lineIndex !== null && activeIndex === f.lineIndex;
                  return (
                    <button
                      key={f.key}
                      type="button"
                      data-testid={`statutory-field-${f.key}`}
                      disabled={f.lineIndex === null}
                      onClick={() => f.lineIndex !== null && handleSelect(f.lineIndex)}
                      className={`w-full text-left px-3 py-2 rounded-xl border text-xs transition-colors flex items-center justify-between gap-2 ${
                        isLinkedActive
                          ? 'bg-[#EEF5F0] border-[#5B7D65] text-[#283E30]'
                          : 'bg-[#F8F4EE]/70 border-[#E8DED3] text-[#39322D] hover:bg-[#F3ECE3]'
                      } ${f.lineIndex === null ? 'cursor-default opacity-85' : 'cursor-pointer'}`}
                    >
                      <span className="text-[11px] font-mono text-[#6F635B] shrink-0">{f.label}</span>
                      <span className="font-semibold truncate">{f.value}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="space-y-2">
            <div className="text-[11px] font-bold uppercase tracking-wider text-[#6F635B]">
              Detected OCR Lines ({lines.length})
            </div>
            {lines.length === 0 ? (
              <div className="p-3 rounded-xl bg-[#F8F4EE] border border-dashed border-[#E8DED3] text-xs text-[#6F635B]">
                No OCR text lines detected in this image.
              </div>
            ) : (
              <div className="max-h-72 overflow-y-auto space-y-1.5 pr-1">
                {lines.map((line, idx) => {
                  const isSelected = activeIndex === idx;
                  return (
                    <button
                      key={line.line_id || `line-row-${idx}`}
                      type="button"
                      data-testid={`ocr-line-row-${idx}`}
                      onClick={() => handleSelect(idx)}
                      className={`w-full text-left px-3 py-2 rounded-xl border text-xs transition-colors flex items-start justify-between gap-2 ${
                        isSelected
                          ? 'bg-[#EEF5F0] border-[#5B7D65] text-[#283E30] font-semibold'
                          : 'bg-white border-[#E8DED3] text-[#39322D] hover:bg-[#F8F4EE]'
                      }`}
                    >
                      <span className="break-words leading-snug">{line.text}</span>
                      <span className="text-[10px] font-mono text-[#6F635B] shrink-0">
                        {Math.round((line.confidence || 0) * 100)}%
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
