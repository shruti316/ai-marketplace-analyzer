import React from 'react';
import { QrCode, CheckCircle2, AlertTriangle, HelpCircle } from 'lucide-react';
import { Badge } from '../ui/Badge';
import { BarcodeFindings } from '../../services/investigateService';

interface BarcodeQrPanelProps {
  barcodeFindings?: BarcodeFindings | null;
}

export const BarcodeQrPanel: React.FC<BarcodeQrPanelProps> = ({ barcodeFindings }) => {
  const status = barcodeFindings?.status || 'UNASSESSED';
  const items = barcodeFindings?.items || [];

  const badgeVariant =
    status === 'DETECTED'
      ? 'risk-low'
      : status === 'NONE_DETECTED' || status === 'UNASSESSED'
      ? 'default'
      : 'risk-moderate';

  return (
    <div className="p-5 sm:p-6 rounded-2xl bg-[#FFFCF8] border border-[#E8DED3] shadow-xs space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <QrCode className="w-4 h-4 text-[#7A5448]" />
          <h3 className="text-sm font-bold text-[#39322D]">
            Stage 2 — Barcode &amp; QR Reader (EAN-13 Checksum)
          </h3>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="default" size="sm">Zero Penalty Missing</Badge>
          <Badge variant={badgeVariant} size="sm">{status}</Badge>
        </div>
      </div>

      {items.length > 0 ? (
        <div className="space-y-2.5">
          {items.map((item, idx) => (
            <div
              key={`${item.symbology}-${item.code}-${idx}`}
              className="p-3 rounded-xl bg-[#F8F4EE] border border-[#E8DED3] flex flex-wrap items-center justify-between gap-2 text-xs"
            >
              <div className="space-y-0.5 min-w-0">
                <div className="font-mono font-bold text-[#39322D] break-all">
                  {item.code}
                </div>
                <div className="text-[11px] text-[#6F635B]">
                  Symbology: <span className="font-mono">{item.symbology}</span>
                  {item.bbox ? ` · Box [${item.bbox.join(', ')}]` : ''}
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {item.ean13_checksum_valid === true && (
                  <Badge variant="risk-low" size="sm">
                    <span className="inline-flex items-center gap-1">
                      <CheckCircle2 className="w-3 h-3" />
                      EAN-13 Checksum Valid
                    </span>
                  </Badge>
                )}
                {item.ean13_checksum_valid === false && (
                  <Badge variant="risk-elevated" size="sm">
                    <span className="inline-flex items-center gap-1">
                      <AlertTriangle className="w-3 h-3" />
                      EAN-13 Checksum Invalid
                    </span>
                  </Badge>
                )}
                {item.ean13_checksum_valid === null && (
                  <Badge variant="default" size="sm">
                    {item.is_qr ? 'QR Payload' : 'Non-EAN13'}
                  </Badge>
                )}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="p-3 rounded-xl bg-[#F8F4EE] border border-[#E8DED3] text-xs text-[#6F635B] flex items-center gap-2">
          <HelpCircle className="w-4 h-4 shrink-0 text-[#7A5448]" />
          <span>
            {status === 'NONE_DETECTED'
              ? 'No 1D barcode or QR code decoded in this image (missing/unreadable codes impose zero penalty).'
              : 'Barcode/QR detection is UNASSESSED for this asset (zero penalty applied).'}
          </span>
        </div>
      )}

      <div className="text-[11px] text-[#6F635B]">
        Validation note: Synthetic EAN-13 &amp; QR decoding tested; real phone-photo accuracy remains UNTESTED until sample photos are added.
      </div>
    </div>
  );
};
