import React, { useRef, useState } from 'react';
import { UploadCloud, Eye, X, AlertCircle } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { investigateService, ImageInspectionResult } from '../../services/investigateService';
import { OcrOverlayViewer } from '../../components/vision/OcrOverlayViewer';
import { QualityGatePanel } from '../../components/vision/QualityGatePanel';

export const VisionLabPage: React.FC = () => {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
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
      const res = await investigateService.inspectImage(base64Data);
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

        {result && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-[#E8DED3] text-xs">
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
        )}
      </div>

      {result && <QualityGatePanel gate={result.quality_findings.quality_gate} />}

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
