import React, { useRef, useState } from 'react';
import { Camera, HelpCircle, UploadCloud, Sparkles, X, Loader2, Maximize2 } from 'lucide-react';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { investigateService, ListingVsBuyerPhotosResult } from '../../services/investigateService';

interface ListingVsBuyerPhotosCardProps {
  comparison?: ListingVsBuyerPhotosResult | null;
  listingImages?: string[];
  listingUrl?: string | null;
  onComparisonUpdated?: (updated: ListingVsBuyerPhotosResult) => void;
}

function normalizeVerdictDisplay(raw: string): 'Consistent' | 'Minor Differences' | 'Visual Mismatch' | 'Insufficient Evidence' {
  const upper = (raw || '').toUpperCase().trim();
  if (upper === 'CONSISTENT') return 'Consistent';
  if (upper === 'MINOR DIFFERENCES' || upper === 'MINOR_DIFFERENCES') return 'Minor Differences';
  if (upper === 'DIFFERENT' || upper === 'VISUAL MISMATCH' || upper === 'VISUAL_MISMATCH') return 'Visual Mismatch';
  return 'Insufficient Evidence';
}

export const ListingVsBuyerPhotosCard: React.FC<ListingVsBuyerPhotosCardProps> = ({
  comparison,
  listingImages = [],
  listingUrl,
  onComparisonUpdated,
}) => {
  const [uploadedPhotos, setUploadedPhotos] = useState<Array<{ name: string; base64: string }>>([]);
  const [isComparing, setIsComparing] = useState(false);
  const [compareError, setCompareError] = useState<string | null>(null);
  const [lightboxItem, setLightboxItem] = useState<{
    kind: 'listing' | 'buyer';
    index: number;
    imageUrl: string;
    matchedListingUrl?: string | null;
    source?: string | null;
    rating?: number | null;
    snippet?: string | null;
    verdict?: string | null;
    clipSim?: number | null;
    shapeSim?: number | null;
    deltaE?: number | null;
    reason?: string | null;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const pairs = comparison?.pairs || [];
  const isUnassessed = !comparison || comparison.status === 'UNASSESSED' || pairs.length === 0;

  const normalizedCounts = pairs.reduce(
    (acc, p) => {
      const v = normalizeVerdictDisplay(p.verdict);
      if (v === 'Consistent') acc.consistent += 1;
      else if (v === 'Minor Differences') acc.minorDifferences += 1;
      else if (v === 'Visual Mismatch') acc.visualMismatch += 1;
      else acc.insufficientEvidence += 1;
      return acc;
    },
    { consistent: 0, minorDifferences: 0, visualMismatch: 0, insufficientEvidence: 0 }
  );

  // Build up to 6 unique listing images + up to 6 buyer images for the 3+3 inspection grid
  const displayListingPhotos = Array.from(
    new Set([
      ...(comparison?.listing_images || []).map((l) => l.image_url),
      ...listingImages,
      ...pairs.map((p) => p.best_listing_image_url).filter((u): u is string => Boolean(u)),
    ].filter((u): u is string => Boolean(u && u.length > 8)))
  ).slice(0, 6);

  const displayBuyerPhotos = (
    comparison?.buyer_images && comparison.buyer_images.length > 0
      ? comparison.buyer_images
      : pairs.map((p) => ({
          image_url: p.target_image_url || '',
          source: p.target_source || 'BUYER_REVIEW_PHOTO',
          rating: p.rating ?? null,
          review_snippet: p.review_snippet ?? null,
          verified_purchase: p.verified_purchase ?? null,
          verdict: p.verdict,
          reason: p.reason,
        }))
  ).slice(0, 6);

  const handleFilesSelected = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setCompareError(null);
    const remaining = Math.max(0, 6 - uploadedPhotos.length);
    const chosen = Array.from(files).slice(0, remaining).filter((f) => f.type.startsWith('image/'));
    if (chosen.length === 0) {
      setCompareError('Please choose PNG, JPG, or WebP images.');
      return;
    }

    const loaded = await Promise.all(
      chosen.map(
        (file) =>
          new Promise<{ name: string; base64: string }>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve({ name: file.name, base64: String(reader.result || '') });
            reader.onerror = () => reject(new Error(`Failed to read ${file.name}`));
            reader.readAsDataURL(file);
          })
      )
    );
    setUploadedPhotos((prev) => [...prev, ...loaded].slice(0, 6));
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleRunManualCompare = async () => {
    if (uploadedPhotos.length === 0) return;
    setIsComparing(true);
    setCompareError(null);
    try {
      const updated = await investigateService.compareBuyerPhotos({
        listing_url: listingUrl || undefined,
        listing_images: displayListingPhotos,
        buyer_review_images: uploadedPhotos.map((u) => u.base64),
        buyer_variant_known: false,
      });
      onComparisonUpdated?.(updated);
    } catch (err: any) {
      setCompareError(err?.message || 'Failed to compare buyer photos.');
    } finally {
      setIsComparing(false);
    }
  };

  return (
    <div id="tech-buyer-photos" className="scroll-mt-24">
      <div className="p-5 rounded-2xl bg-[#FFFCF8] border border-[var(--line)] shadow-xs space-y-4">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[var(--line)]">
          <div className="flex items-center gap-2">
            <Camera className="w-4 h-4 text-[var(--accent)]" />
            <div>
              <h4 className="text-sm font-bold text-[#39322D]">
                Listing vs Buyer Photos
              </h4>
              <p className="text-[11px] text-[#6F635B]">
                Compares up to 6 listing assets against up to 6 buyer photos (CLIP ViT-B/32, silhouette &amp; lighting-aware CIELAB)
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant="default" size="sm">Zero Score Penalty</Badge>
            <Badge
              variant={
                isUnassessed
                  ? 'default'
                  : normalizedCounts.visualMismatch > 0
                  ? 'risk-elevated'
                  : normalizedCounts.consistent > 0
                  ? 'risk-low'
                  : 'risk-moderate'
              }
              size="sm"
            >
              {isUnassessed
                ? 'Insufficient Evidence / Unassessed'
                : `${normalizedCounts.consistent} Consistent · ${normalizedCounts.minorDifferences} Minor Diff · ${normalizedCounts.visualMismatch} Mismatch`}
            </Badge>
          </div>
        </div>

        {/* Manual Buyer Photo Upload Bar */}
        <div className="p-3 rounded-xl bg-[#F8F4EE]/80 border border-[#E8DED3] space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-semibold text-[#39322D] flex items-center gap-1.5">
              <UploadCloud className="w-3.5 h-3.5 text-[#7A5448]" />
              <span>Upload Buyer Review Photos (up to 6 images)</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                multiple
                className="hidden"
                onChange={(e) => void handleFilesSelected(e.target.files)}
              />
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => fileInputRef.current?.click()}
                disabled={isComparing || uploadedPhotos.length >= 6}
                leftIcon={<UploadCloud className="w-3.5 h-3.5" />}
              >
                Add Buyer Photos ({uploadedPhotos.length}/6)
              </Button>
              {uploadedPhotos.length > 0 && (
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={handleRunManualCompare}
                  disabled={isComparing}
                  isLoading={isComparing}
                  leftIcon={isComparing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                >
                  {isComparing ? 'Comparing...' : 'Compare Buyer Photos'}
                </Button>
              )}
            </div>
          </div>

          {uploadedPhotos.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              {uploadedPhotos.map((u, idx) => (
                <div key={idx} className="relative group rounded-lg border border-[#E8DED3] bg-white p-1">
                  <img src={u.base64} alt={u.name} className="h-12 w-12 object-cover rounded" />
                  <button
                    type="button"
                    onClick={() => setUploadedPhotos((prev) => prev.filter((_, i) => i !== idx))}
                    className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-[#39322D] text-white flex items-center justify-center text-[10px] cursor-pointer"
                    title="Remove photo"
                  >
                    <X className="w-2.5 h-2.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {compareError && (
            <div className="text-[11px] text-rose-700 font-medium">{compareError}</div>
          )}
        </div>

        {/* Clean A & B Independent Source Galleries (Up to 6 Listing vs Up to 6 Buyer) */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* A. Listing Product Images */}
          <div className="p-3.5 rounded-xl bg-[#F8F4EE] border border-[#E8DED3] space-y-2.5">
            <div className="flex items-center justify-between text-xs gap-2">
              <span className="font-bold text-[#39322D] font-mono uppercase text-[11px]">
                A. Listing Product Images ({displayListingPhotos.length}/6)
              </span>
              <span className="text-[10px] font-mono text-[#6F635B]">Merchant / Catalogue Gallery</span>
            </div>
            {displayListingPhotos.length > 0 ? (
              <div className="grid grid-cols-3 gap-2">
                {displayListingPhotos.map((src, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() =>
                      setLightboxItem({
                        kind: 'listing',
                        index: idx,
                        imageUrl: src,
                        source: 'Listing Gallery',
                      })
                    }
                    className="aspect-square rounded-lg bg-white border border-[#E8DED3] overflow-hidden flex items-center justify-center p-1 relative group cursor-pointer hover:border-[#7A5448] transition-colors"
                    title={`Inspect Listing Photo #${idx + 1}`}
                  >
                    <img src={src} alt={`Listing product photo ${idx + 1}`} className="max-h-full max-w-full object-contain" />
                    <span className="absolute top-1 left-1 text-[9px] font-mono px-1 rounded bg-[#39322D]/75 text-white">
                      #{idx + 1}
                    </span>
                    <span className="absolute top-1 right-1 opacity-0 group-hover:opacity-100 transition-opacity p-0.5 rounded bg-[#39322D]/70 text-white">
                      <Maximize2 className="w-2.5 h-2.5" />
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <div className="h-24 rounded-lg bg-white border border-dashed border-[#E8DED3] flex items-center justify-center text-[11px] text-[#6F635B] text-center px-3">
                No listing images retrieved
              </div>
            )}
          </div>

          {/* B. Buyer Review Images (Strictly Independent Customer Photos — 2x3 Grid + Lightbox Only) */}
          <div className="p-3.5 rounded-xl bg-[#F8F4EE] border border-[#E8DED3] space-y-2.5">
            <div className="flex items-center justify-between text-xs gap-2">
              <span className="font-bold text-[#39322D] font-mono uppercase text-[11px]">
                B. Buyer Review Images ({displayBuyerPhotos.length}/6)
              </span>
              <span className="text-[10px] font-mono text-[#6F635B]">Customer Submissions Only · Click to Inspect</span>
            </div>
            {displayBuyerPhotos.length > 0 ? (
              <div className="grid grid-cols-3 gap-2">
                {displayBuyerPhotos.map((bp, idx) => {
                  const matchedPair = pairs.find((p) => p.target_index === idx || p.target_image_url === bp.image_url);
                  const verdictLabel = bp.verdict || matchedPair?.verdict || null;
                  const reasonText = (bp as any).reason || matchedPair?.reason || null;
                  const clipSim = matchedPair?.clip_similarity ?? null;
                  const shapeSim = matchedPair?.structural_similarity ?? null;
                  const deltaE = matchedPair?.foreground_color_diff ?? null;
                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() =>
                        setLightboxItem({
                          kind: 'buyer',
                          index: idx,
                          imageUrl: bp.image_url,
                          matchedListingUrl: matchedPair?.best_listing_image_url || displayListingPhotos[0] || null,
                          source: bp.source || matchedPair?.target_source || 'Buyer Review Photo',
                          rating: bp.rating ?? matchedPair?.rating ?? null,
                          snippet: bp.review_snippet ?? matchedPair?.review_snippet ?? null,
                          verdict: verdictLabel,
                          clipSim,
                          shapeSim,
                          deltaE,
                          reason: reasonText,
                        })
                      }
                      title={reasonText || bp.review_snippet || bp.source || `Buyer Review Photo #${idx + 1}`}
                      className="rounded-lg bg-white border border-[#E8DED3] overflow-hidden flex flex-col justify-between p-1 space-y-1 text-left group cursor-pointer hover:border-[#7A5448] transition-colors"
                    >
                      <div className="aspect-square w-full overflow-hidden rounded flex items-center justify-center bg-[#FFFCF8] relative">
                        {bp.image_url ? (
                          <img src={bp.image_url} alt={`Buyer review image ${idx + 1}`} className="h-full w-full object-cover rounded" />
                        ) : (
                          <span className="text-[10px] text-[#6F635B]">Unavailable</span>
                        )}
                        <span className="absolute top-1 left-1 text-[9px] font-mono px-1 rounded bg-[#39322D]/75 text-white">
                          #{idx + 1}
                        </span>
                        <span className="absolute top-1 right-1 opacity-0 group-hover:opacity-100 transition-opacity p-0.5 rounded bg-[#39322D]/70 text-white">
                          <Maximize2 className="w-2.5 h-2.5" />
                        </span>
                        {verdictLabel && (
                          <span className="absolute bottom-1 left-1 right-1 text-center text-[9px] font-mono font-bold px-1 py-0.5 rounded bg-black/75 text-white truncate">
                            {normalizeVerdictDisplay(verdictLabel)}
                          </span>
                        )}
                      </div>
                      <div className="px-0.5 space-y-0.5 w-full">
                        <div className="flex items-center justify-between gap-1 text-[9px] font-mono text-[#6F635B]">
                          <span className="truncate">
                            {bp.source === 'MANUAL_BUYER_UPLOAD' || bp.source === 'BUYER_REVIEW_PHOTO'
                              ? 'Manual Upload'
                              : bp.source === 'URL_REVIEW_PHOTO'
                              ? 'Review Photo'
                              : bp.source || 'Buyer Photo'}
                          </span>
                          {typeof bp.rating === 'number' && <span className="font-bold text-[#39322D]">★{bp.rating}</span>}
                        </div>
                        {(clipSim !== null || deltaE !== null) && (
                          <div className="text-[9px] font-mono text-[#51463E] truncate">
                            {clipSim !== null ? `CLIP ${Math.round(clipSim * 100)}%` : ''}
                            {deltaE !== null ? `${clipSim !== null ? ' · ' : ''}ΔE ${deltaE.toFixed(1)}` : ''}
                          </div>
                        )}
                        {(bp.review_snippet || reasonText) && (
                          <p className="text-[9px] text-[#51463E] line-clamp-1 leading-tight">
                            {bp.review_snippet || reasonText}
                          </p>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="h-24 rounded-lg bg-white border border-dashed border-[#E8DED3] flex flex-col items-center justify-center text-[11px] text-[#6F635B] text-center px-3 space-y-1">
                <span className="font-semibold text-[#39322D]">No buyer review photos found</span>
                <span className="text-[10px]">
                  Only real customer-submitted review images appear here (never listing photos). Upload manually above to compare.
                </span>
              </div>
            )}
          </div>
        </div>

        {isUnassessed ? (
          <div className="p-3 rounded-xl bg-[var(--canvas)] border border-dashed border-[var(--line)] text-xs text-[#51463E] flex items-center gap-2">
            <HelpCircle className="w-4 h-4 text-[var(--accent)] shrink-0" />
            <span>
              {comparison?.note || 'No buyer review photos found or provided (UNASSESSED, zero penalty applied).'}
            </span>
          </div>
        ) : comparison?.note && displayBuyerPhotos.length < 6 ? (
          <p className="text-[11px] text-[#51463E]">
            {comparison.note}
          </p>
        ) : null}

        <p className="text-[11px] text-[#6F635B] italic">
          Visual consistency or mismatch observations reflect image comparison only and never alter trust scores or establish inauthenticity.
        </p>
      </div>

      {/* Lightbox Modal for Enlarged Photo + Pair Comparison Inspection */}
      {lightboxItem && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Photo Inspection Modal"
          onClick={() => setLightboxItem(null)}
        >
          <div
            className="w-full max-w-2xl rounded-2xl bg-[#FFFCF8] border border-[#E8DED3] shadow-xl p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#E8DED3]">
              <div className="flex items-center gap-2 text-xs font-bold text-[#39322D] font-mono uppercase">
                <span>
                  {lightboxItem.kind === 'buyer'
                    ? `Buyer Review Photo #${lightboxItem.index + 1}`
                    : `Listing Photo #${lightboxItem.index + 1}`}
                </span>
                {typeof lightboxItem.rating === 'number' && (
                  <span className="px-2 py-0.5 rounded bg-[#F8F4EE] border border-[#E8DED3]">
                    ★{lightboxItem.rating}
                  </span>
                )}
                {lightboxItem.verdict && (
                  <Badge
                    variant={
                      normalizeVerdictDisplay(lightboxItem.verdict) === 'Consistent'
                        ? 'risk-low'
                        : normalizeVerdictDisplay(lightboxItem.verdict) === 'Visual Mismatch'
                        ? 'risk-elevated'
                        : 'risk-moderate'
                    }
                    size="sm"
                  >
                    {normalizeVerdictDisplay(lightboxItem.verdict)}
                  </Badge>
                )}
              </div>
              <button
                type="button"
                onClick={() => setLightboxItem(null)}
                className="p-1.5 rounded-lg bg-[#F8F4EE] hover:bg-[#EFE6DB] text-[#39322D] cursor-pointer"
                aria-label="Close photo preview"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className={`grid gap-4 ${lightboxItem.kind === 'buyer' && lightboxItem.matchedListingUrl ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'}`}>
              {lightboxItem.kind === 'buyer' && lightboxItem.matchedListingUrl && (
                <div className="rounded-xl bg-[#F8F4EE] border border-[#E8DED3] p-2.5 space-y-1.5">
                  <div className="text-[10px] font-mono uppercase text-[#6F635B]">Closest Listing Reference</div>
                  <img
                    src={lightboxItem.matchedListingUrl}
                    alt="Matched listing reference"
                    className="w-full max-h-64 object-contain rounded-lg bg-white"
                  />
                </div>
              )}
              <div className="rounded-xl bg-[#F8F4EE] border border-[#E8DED3] p-2.5 space-y-1.5">
                <div className="text-[10px] font-mono uppercase text-[#6F635B]">
                  {lightboxItem.source || 'Inspected Image'}
                </div>
                <img
                  src={lightboxItem.imageUrl}
                  alt="Enlarged inspection preview"
                  className="w-full max-h-64 object-contain rounded-lg bg-white"
                />
              </div>
            </div>

            {lightboxItem.kind === 'buyer' && (
              <div className="p-3 rounded-xl bg-[#F8F4EE] border border-[#E8DED3] space-y-1.5 text-xs">
                <div className="font-mono text-[11px] text-[#39322D] flex flex-wrap gap-3">
                  <span>
                    CLIP Similarity: {typeof lightboxItem.clipSim === 'number' ? `${Math.round(lightboxItem.clipSim * 100)}%` : 'N/A'}
                  </span>
                  {typeof lightboxItem.shapeSim === 'number' && (
                    <span>Shape Match: {Math.round(lightboxItem.shapeSim * 100)}%</span>
                  )}
                  <span>
                    Foreground ΔE: {typeof lightboxItem.deltaE === 'number' ? lightboxItem.deltaE.toFixed(1) : 'Unassessed'}
                  </span>
                </div>
                {lightboxItem.reason && (
                  <p className="text-[#51463E] leading-relaxed">{lightboxItem.reason}</p>
                )}
                {lightboxItem.snippet && (
                  <p className="text-[11px] text-[#6F635B] italic">&ldquo;{lightboxItem.snippet}&rdquo;</p>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
