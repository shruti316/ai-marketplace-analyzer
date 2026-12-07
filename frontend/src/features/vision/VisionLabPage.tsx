import React, { useRef, useState } from 'react';
import { UploadCloud, Eye, X, AlertCircle } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { investigateService, ImageInspectionResult } from '../../services/investigateService';
import { OcrOverlayViewer } from '../../components/vision/OcrOverlayViewer';
import { QualityGatePanel } from '../../components/vision/QualityGatePanel';
import { ListingPackagingCheckPanel } from '../../components/vision/ListingPackagingCheckPanel';
import { BarcodeQrPanel } from '../../components/vision/BarcodeQrPanel';

export const VisionLabPage: React.FC = () => {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [listingBrand, setListingBrand] = useState('');
  const [listingMrpInput, setListingMrpInput] = useState('');
  const [sellingPriceInput, setSellingPriceInput] = useState('');
  const [listingNetQtyInput, setListingNetQtyInput] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [result, setResult] = useState<ImageInspectionResult | null>(null);
  const [selectedLineIndex, setSelectedLineIndex] = useState<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleFile = (file: File) => {
    setErrorMessage(null);
    setResult(null);
    setSelectedLineIndex(null);
    setSelectedFile(file);
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(URL.createObjectURL(file));
  };

  const handleClear = () => {
    setSelectedFile(null);
    setResult(null);
    setErrorMessage(null);
    setSelectedLineIndex(null);
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      setPreviewUrl(null);
    }
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleAnalyze = async () => {
    if (!selectedFile) return;
    setIsProcessing(true);
    setErrorMessage(null);
    setSelectedLineIndex(null);

    try {
      const base64Data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = () => reject(new Error('Failed to read image file'));
        reader.readAsDataURL(selectedFile);
      });
      const parsedMrp = Number(listingMrpInput);
      const parsedSelling = Number(sellingPriceInput);
      const res = await investigateService.inspectImage(
        base64Data,
        listingBrand.trim() || undefined,
        undefined,
        {
          listingMrp: listingMrpInput.trim() && !Number.isNaN(parsedMrp) && parsedMrp > 0 ? parsedMrp : undefined,
          observedPrice: sellingPriceInput.trim() && !Number.isNaN(parsedSelling) && parsedSelling > 0 ? parsedSelling : undefined,
          listingNetQuantity: listingNetQtyInput.trim() || undefined,
        }
      );
      setResult(res);
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Vision inspection failed.');
    } finally {
      setIsProcessing(false);
    }
  };

  const dimsText =
    result?.image_metadata.width !== null &&
    result?.image_metadata.width !== undefined &&
    result?.image_metadata.height !== null &&
    result?.image_metadata.height !== undefined
      ? `${result.image_metadata.width} × ${result.image_metadata.height}px`
      : 'UNASSESSED';

  return (
    <div className="max-w-6xl mx-auto space-y-6 pb-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-editorial font-bold text-[#39322D] tracking-tight">
            Vision Lab
          </h1>
          <p className="text-sm text-[#6F635B] mt-0.5">
            Upload product or packaging photos to inspect measured CV telemetry and interactive OCR bounding boxes.
          </p>
        </div>
        {result && (
          <Badge
            variant={result.processing_status === 'COMPLETED' ? 'risk-low' : 'risk-moderate'}
            size="sm"
          >
            {result.processing_status}
          </Badge>
        )}
      </div>

      <div className="p-5 sm:p-6 rounded-2xl bg-[#FFFCF8] border border-[#E8DED3] shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.[0]) handleFile(e.target.files[0]);
              }}
            />
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => fileInputRef.current?.click()}
              leftIcon={<UploadCloud className="w-4 h-4 text-[#7A5448]" />}
            >
              {selectedFile ? 'Change Image' : 'Upload Packaging Image'}
            </Button>
            {selectedFile && (
              <span className="text-xs font-mono text-[#6F635B]">{selectedFile.name}</span>
            )}
          </div>

          {selectedFile && (
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleClear}
                disabled={isProcessing}
                leftIcon={<X className="w-4 h-4" />}
              >
                Clear
              </Button>
              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={handleAnalyze}
                isLoading={isProcessing}
                leftIcon={<Eye className="w-4 h-4" />}
              >
                {isProcessing ? 'Inspecting...' : 'Run Inspection'}
              </Button>
            </div>
          )}
        </div>

        {errorMessage && (
          <div className="p-3 rounded-xl bg-[var(--bad-bg)] border border-[var(--bad)]/30 text-xs text-[var(--bad-ink)] flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-[#E8DED3] text-xs">
          <label className="space-y-1">
            <span className="font-mono text-[11px] text-[#6F635B]">Listing Brand (optional)</span>
            <input
              type="text"
              value={listingBrand}
              onChange={(e) => setListingBrand(e.target.value)}
              placeholder="e.g. Britannia"
              className="w-full px-2.5 py-1.5 rounded-lg bg-[#F8F4EE] border border-[#E8DED3] text-[#39322D] focus:outline-none focus:border-[#7A5448]"
            />
          </label>
          <label className="space-y-1">
            <span className="font-mono text-[11px] text-[#6F635B]">Listed MRP (₹, optional)</span>
            <input
              type="number"
              min="0"
              step="0.01"
              value={listingMrpInput}
              onChange={(e) => setListingMrpInput(e.target.value)}
              placeholder="e.g. 120"
              className="w-full px-2.5 py-1.5 rounded-lg bg-[#F8F4EE] border border-[#E8DED3] text-[#39322D] focus:outline-none focus:border-[#7A5448]"
            />
          </label>
          <label className="space-y-1">
            <span className="font-mono text-[11px] text-[#6F635B]">Selling Price (₹, optional)</span>
            <input
              type="number"
              min="0"
              step="0.01"
              value={sellingPriceInput}
              onChange={(e) => setSellingPriceInput(e.target.value)}
              placeholder="e.g. 105"
              className="w-full px-2.5 py-1.5 rounded-lg bg-[#F8F4EE] border border-[#E8DED3] text-[#39322D] focus:outline-none focus:border-[#7A5448]"
            />
          </label>
          <label className="space-y-1">
            <span className="font-mono text-[11px] text-[#6F635B]">Listed Net Qty (optional)</span>
            <input
              type="text"
              value={listingNetQtyInput}
              onChange={(e) => setListingNetQtyInput(e.target.value)}
              placeholder="e.g. 200 g"
              className="w-full px-2.5 py-1.5 rounded-lg bg-[#F8F4EE] border border-[#E8DED3] text-[#39322D] focus:outline-none focus:border-[#7A5448]"
            />
          </label>
        </div>

        {result && (
          <div className="space-y-3 pt-2 border-t border-[#E8DED3] text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3 rounded-xl bg-[#F8F4EE] border border-[#E8DED3]">
                <div className="font-mono text-[11px] text-[#6F635B]">Dimensions</div>
                <div className="font-bold text-[#39322D] mt-0.5">{dimsText}</div>
              </div>
              <div className="p-3 rounded-xl bg-[#F8F4EE] border border-[#E8DED3]">
                <div className="font-mono text-[11px] text-[#6F635B]">Laplacian Blur</div>
                <div className="font-bold text-[#39322D] mt-0.5">
                  {typeof result.quality_findings.blur_score === 'number'
                    ? result.quality_findings.blur_score.toFixed(1)
                    : 'UNASSESSED'}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-[#F8F4EE] border border-[#E8DED3]">
                <div className="font-mono text-[11px] text-[#6F635B]">OCR Words</div>
                <div className="font-bold text-[#39322D] mt-0.5">
                  {result.ocr_findings.word_count !== null ? result.ocr_findings.word_count : 'UNASSESSED'}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-[#F8F4EE] border border-[#E8DED3]">
                <div className="font-mono text-[11px] text-[#6F635B]">OCR Compliance</div>
                <div className="font-bold text-[#39322D] mt-0.5 truncate">
                  {result.ocr_findings.compliance_status || 'UNASSESSED'}
                </div>
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-[#F8F4EE]/70 border border-[#E8DED3]">
              <div className="font-mono text-[10px] uppercase text-[#6F635B] font-semibold mb-2">
                Extracted Packaging Label Fields (Source: Uploaded Photograph)
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-3 gap-2.5 text-[11px]">
                {[
                  { key: 'brand_name', label: 'Brand Name', val: result.ocr_findings.extracted_brand || result.ocr_findings.statutory_fields?.brand_name?.normalized_value },
                  { key: 'product_name', label: 'Product Name', val: result.ocr_findings.extracted_product_name || result.ocr_findings.statutory_fields?.product_name?.normalized_value },
                  { key: 'sku_or_model', label: 'Model Number', val: result.ocr_findings.extracted_model_number },
                  { key: 'mrp', label: 'MRP', val: result.ocr_findings.extracted_mrp ? `₹${result.ocr_findings.extracted_mrp}` : result.ocr_findings.statutory_fields?.mrp?.normalized_value },
                  { key: 'net_quantity', label: 'Net Quantity', val: result.ocr_findings.extracted_net_quantity || result.ocr_findings.statutory_fields?.net_quantity?.normalized_value },
                  { key: 'batch_number', label: 'Batch Number', val: result.ocr_findings.extracted_batch_code || result.ocr_findings.statutory_fields?.batch_number?.normalized_value },
                  { key: 'mfg_or_pkd_date', label: 'Mfg / Packing Date', val: result.ocr_findings.extracted_mfg_date || result.ocr_findings.statutory_fields?.mfg_or_pkd_date?.normalized_value },
                  { key: 'expiry_or_best_before', label: 'Expiry / Best Before', val: result.ocr_findings.extracted_expiry_date || result.ocr_findings.statutory_fields?.expiry_or_best_before?.normalized_value },
                  { key: 'manufacturer', label: 'Manufacturer', val: result.ocr_findings.extracted_manufacturer || result.ocr_findings.statutory_fields?.manufacturer?.normalized_value },
                ].map((f) => {
                  const sf = result.ocr_findings.statutory_fields?.[f.key];
                  const rawSt = sf?.validation_status;
                  const conf = typeof sf?.confidence === 'number' ? sf.confidence : null;
                  const isNA = rawSt === 'NOT_APPLICABLE_FOR_CATEGORY' || sf?.applicable_for_category === false;
                  const isLow = !isNA && (rawSt === 'UNREADABLE_LOW_CONFIDENCE' || (Boolean(f.val) && conf !== null && conf > 0 && conf < 0.6));
                  const stateLabel = isNA ? 'Not Applicable' : isLow ? 'Low Confidence' : f.val ? 'Detected' : 'Not Detected';
                  const pillCls = isNA
                    ? 'bg-[#F8F4EE] text-[#6F635B] border-[#E8DED3]'
                    : isLow
                    ? 'bg-[#F5E9D3] text-[#7F531D] border-[#E5CFA8]'
                    : f.val
                    ? 'bg-[#DCE3D8] text-[#35543E] border-[#C1D0BC]'
                    : 'bg-white text-[#8C7B6E] border-[#E8DED3]';
                  return (
                    <div key={f.label} className="p-2.5 rounded-lg bg-white border border-[#E8DED3] flex flex-col justify-between gap-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[10px] font-mono text-[#6F635B]">{f.label}</span>
                        <span className={`text-[9px] font-mono font-semibold px-1.5 py-0.5 rounded border ${pillCls}`}>
                          {stateLabel}
                        </span>
                      </div>
                      <span className={`font-semibold ${f.val ? 'text-[#39322D]' : 'italic font-normal text-[#8C7B6E]'}`}>
                        {f.val || 'Not detected'}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>

      {result && <QualityGatePanel gate={result.quality_findings.quality_gate} />}

      {result && <BarcodeQrPanel barcodeFindings={result.barcode_findings} />}

      {result && <ListingPackagingCheckPanel conflicts={result.ocr_findings.listing_conflicts} />}

      {previewUrl && (
        <OcrOverlayViewer
          imageSrc={previewUrl}
          lines={result?.ocr_findings.lines || []}
          imageDimensions={result?.ocr_findings.image_dimensions}
          statutoryFields={result?.ocr_findings.statutory_fields}
          selectedIndex={selectedLineIndex}
          onSelectLine={setSelectedLineIndex}
          title="Stage 1 — Interactive OCR Bounding Boxes & Statutory Fields"
        />
      )}
    </div>
  );
};
