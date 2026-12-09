import {
  evaluateListingPackagingConflicts,
  ListingPackagingConflicts,
  PackagingOCRResult,
  StatutoryFieldEvidence,
} from './neural_ocr_service';

export interface ParsedStatutoryTextFields {
  extracted_brand: string | null;
  extracted_product_name: string | null;
  extracted_model_number: string | null;
  extracted_mrp: number | null;
  extracted_net_quantity: string | null;
  extracted_batch_code: string | null;
  extracted_mfg_date: string | null;
  extracted_expiry_date: string | null;
  extracted_manufacturer: string | null;
}

const STATUTORY_LINE_PREFIX_RE =
  /^(?:M\.?\s*R\.?\s*P\.?|Maximum\s+Retail\s+Price|Model|SKU|Part\s*No|Net\s*(?:Qty|Quantity|Wt|Weight|Vol|Contents?)|Batch|Lot|B\.?\s*No|Mfg|Manufactured|Pkd|Packed|DOM|Exp|Expiry|Best\s*Before|Use\s*By|Mfd|Marketed|Imported|Customer\s*Care|HELPLINE)\b/i;

/**
 * Parses Legal Metrology packaging declarations directly from raw OCR text lines.
 * Supports Indian comma-grouped MRP strings (e.g. "Rs. 1,499.00") without truncation.
 */
export function parseOcrFieldsFromRawText(
  detectedText: string | null | undefined,
  canonicalBrand?: string | null
): ParsedStatutoryTextFields {
  const empty: ParsedStatutoryTextFields = {
    extracted_brand: null,
    extracted_product_name: null,
    extracted_model_number: null,
    extracted_mrp: null,
    extracted_net_quantity: null,
    extracted_batch_code: null,
    extracted_mfg_date: null,
    extracted_expiry_date: null,
    extracted_manufacturer: null,
  };

  if (!detectedText || typeof detectedText !== 'string' || !detectedText.trim()) {
    return empty;
  }

  const lines = detectedText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const fullText = lines.join('\n');

  const mrpMatch =
    fullText.match(
      /(?:M\.?\s*R\.?\s*P\.?|Maximum\s+Retail\s+Price)\s*(?:\([^)]*\))?\s*[:=\-]?\s*(?:Rs\.?|INR|₹)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i
    ) ||
    fullText.match(
      /(?:M\.?\s*R\.?\s*P\.?|Maximum\s+Retail\s+Price)\s*(?:\([^)]*\))?\s*[:=\-]\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i
    );
  let extractedMrp: number | null = null;
  if (mrpMatch?.[1]) {
    const parsed = Number(mrpMatch[1].replace(/,/g, ''));
    if (Number.isFinite(parsed) && parsed > 0) {
      extractedMrp = parsed;
    }
  }

  const modelMatch = fullText.match(
    /(?:Model(?:\s*(?:No\.?|Number|Name))?|SKU|Part\s*(?:No\.?|#))\s*[:=\-]?\s*([A-Za-z0-9][A-Za-z0-9 \-_.\/]{1,40})/i
  );
  const extractedModel = modelMatch?.[1]?.trim() || null;

  const netQtyLineMatch = fullText.match(
    /(?:Net\s*(?:Qty|Quantity|Wt\.?|Weight|Vol(?:ume)?|Contents?))\s*[:=\-]?\s*([^\r\n]+)/i
  );
  const netQtyInlineMatch = !netQtyLineMatch
    ? fullText.match(
        /\b([0-9]+(?:\.[0-9]+)?\s*(?:Units?|Nos?\.?|Pcs?|Pieces?|Tablets?|Capsules?|ml|mL|L|g|gm|gms|kg|mg))\b/i
      )
    : null;
  const extractedNetQuantity =
    netQtyLineMatch?.[1]?.trim() || netQtyInlineMatch?.[1]?.trim() || null;

  const batchMatch = fullText.match(
    /(?:Batch(?:\s*(?:No\.?|Number|#))?|Lot(?:\s*(?:No\.?|Number))?|B\.?\s*No\.?)\s*[:=\-]?\s*([A-Za-z0-9][A-Za-z0-9\-_\/]{1,32})/i
  );
  const extractedBatch = batchMatch?.[1]?.trim() || null;

  const mfgMatch = fullText.match(
    /(?:Mfg\.?(?:\s*Date)?|Manufactured\s*(?:on|Date)?|Pkd\.?(?:\s*Date)?|Packed\s*(?:on|Date)?|DOM)\s*[:=\-]?\s*([0-9]{1,2}[\/\-][0-9]{2,4}(?:[\/\-][0-9]{2,4})?|[A-Za-z]{3,9}\s*[\-\/]?\s*[0-9]{2,4})/i
  );
  const extractedMfg = mfgMatch?.[1]?.trim() || null;

  const expMatch = fullText.match(
    /(?:Exp\.?(?:\s*Date)?|Expiry(?:\s*Date)?|Best\s*Before|Use\s*By)\s*[:=\-]?\s*([0-9]{1,2}[\/\-][0-9]{2,4}(?:[\/\-][0-9]{2,4})?|[A-Za-z]{3,9}\s*[\-\/]?\s*[0-9]{2,4}|[0-9]+\s*(?:Months?|Years?)\s*(?:from\s*(?:Mfg|Pkd))?)/i
  );
  const extractedExp = expMatch?.[1]?.trim() || null;

  const mfgEntityMatch = fullText.match(
    /(?:Mfd\.?\s*by|Manufactured\s*(?:&?\s*Marketed\s*)?by|Marketed\s*by|Packed\s*by|Imported\s*by|Manufacturer)\s*[:=\-]?\s*([^\r\n]+)/i
  );
  const extractedManufacturer = mfgEntityMatch?.[1]?.trim() || null;

  const explicitBrandMatch = fullText.match(/(?:Brand(?:\s*Name)?)\s*[:=\-]\s*([^\r\n]+)/i);
  let extractedBrand = explicitBrandMatch?.[1]?.trim() || null;
  if (!extractedBrand && canonicalBrand && canonicalBrand.trim().toLowerCase() !== 'generic') {
    const cleanBrand = canonicalBrand.trim();
    const escaped = cleanBrand.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const brandInOcr = new RegExp(`\\b${escaped}\\b`, 'i');
    if (brandInOcr.test(fullText)) {
      extractedBrand = cleanBrand;
    }
  }

  const explicitProductMatch = fullText.match(/(?:Product(?:\s*Name)?)\s*[:=\-]\s*([^\r\n]+)/i);
  let extractedProductName = explicitProductMatch?.[1]?.trim() || null;
  if (!extractedProductName) {
    const headerLine = lines.find((line) => line.length >= 4 && !STATUTORY_LINE_PREFIX_RE.test(line));
    if (headerLine) {
      extractedProductName = headerLine;
    }
  }

  return {
    extracted_brand: extractedBrand,
    extracted_product_name: extractedProductName,
    extracted_model_number: extractedModel,
    extracted_mrp: extractedMrp,
    extracted_net_quantity: extractedNetQuantity,
    extracted_batch_code: extractedBatch,
    extracted_mfg_date: extractedMfg,
    extracted_expiry_date: extractedExp,
    extracted_manufacturer: extractedManufacturer,
  };
}

function makeEvidence(
  fieldName: string,
  normalizedValue: string,
  timestamp: string,
  currency: string | null = null
): StatutoryFieldEvidence {
  return {
    field_name: fieldName,
    applicable_for_category: true,
    raw_extracted_text: normalizedValue,
    normalized_value: normalizedValue,
    currency,
    source_image_sha256: '',
    ocr_engine: 'huggingface_zerogpu_ocr',
    ocr_model_version: 'hf_space',
    confidence: 0.9,
    reliability_band: 'HIGH_CORROBORATED',
    bounding_box: null,
    validation_status: 'EXTRACTED_AND_FORMAT_VALIDATED',
    extraction_timestamp: timestamp,
  };
}

function pickMoreComplete(hfVal: string | null | undefined, parsedVal: string | null): string | null {
  if (parsedVal && (!hfVal || (parsedVal.startsWith(hfVal) && parsedVal.length > hfVal.length))) {
    return parsedVal;
  }
  return hfVal || parsedVal || null;
}

/**
 * Normalizes Hugging Face Space OCR findings when the Space omits `statutory_fields`,
 * truncates comma-formatted MRPs (e.g. `1,499` -> `149`), or omits `listing_conflicts`.
 */
export function enrichHfOcrFindings(params: {
  ocrFindings: Record<string, any> | null | undefined;
  productTitle: string;
  canonicalBrand: string;
  listingMrp?: number | null;
  timestampIso?: string;
}): Record<string, any> {
  const hfOcr = params.ocrFindings || {};
  const timestamp = params.timestampIso || new Date().toISOString();
  const detectedText = typeof hfOcr.detected_text === 'string' ? hfOcr.detected_text : '';
  const parsed = parseOcrFieldsFromRawText(detectedText, params.canonicalBrand);

  const hfStatutory =
    hfOcr.statutory_fields && typeof hfOcr.statutory_fields === 'object' ? hfOcr.statutory_fields : null;

  // Comma-aware MRP parse overrides comma-truncated values from legacy HF regexes.
  const extractedMrp =
    parsed.extracted_mrp !== null
      ? parsed.extracted_mrp
      : typeof hfOcr.extracted_mrp === 'number' && Number.isFinite(hfOcr.extracted_mrp) && hfOcr.extracted_mrp > 0
      ? hfOcr.extracted_mrp
      : null;

  const extractedBrand =
    hfOcr.extracted_brand ||
    hfStatutory?.brand_name?.normalized_value ||
    parsed.extracted_brand ||
    null;
  const extractedProductName =
    hfOcr.extracted_product_name ||
    hfStatutory?.product_name?.normalized_value ||
    parsed.extracted_product_name ||
    null;
  const extractedModelNumber =
    hfOcr.extracted_model_number || hfStatutory?.sku_or_model?.normalized_value || parsed.extracted_model_number || null;
  const extractedNetQty = pickMoreComplete(
    hfOcr.extracted_net_quantity || hfStatutory?.net_quantity?.normalized_value,
    parsed.extracted_net_quantity
  );
  const extractedBatchCode = pickMoreComplete(
    hfOcr.extracted_batch_code || hfStatutory?.batch_number?.normalized_value,
    parsed.extracted_batch_code
  );
  const extractedMfgDate = pickMoreComplete(
    hfOcr.extracted_mfg_date || hfStatutory?.mfg_or_pkd_date?.normalized_value,
    parsed.extracted_mfg_date
  );
  const extractedExpiryDate = pickMoreComplete(
    hfOcr.extracted_expiry_date || hfStatutory?.expiry_or_best_before?.normalized_value,
    parsed.extracted_expiry_date
  );
  const extractedManufacturer = pickMoreComplete(
    hfOcr.extracted_manufacturer || hfStatutory?.manufacturer?.normalized_value,
    parsed.extracted_manufacturer
  );

  const mergedFields: Record<string, StatutoryFieldEvidence> = { ...(hfStatutory || {}) };
  if (extractedMrp !== null) {
    mergedFields.mrp = makeEvidence('mrp', `₹${extractedMrp.toFixed(2)}`, timestamp, 'INR');
  }
  if (extractedBrand && !mergedFields.brand_name) {
    mergedFields.brand_name = makeEvidence('brand_name', extractedBrand, timestamp);
  }
  if (extractedProductName && !mergedFields.product_name) {
    mergedFields.product_name = makeEvidence('product_name', extractedProductName, timestamp);
  }
  if (extractedModelNumber && !mergedFields.sku_or_model) {
    mergedFields.sku_or_model = makeEvidence('sku_or_model', extractedModelNumber, timestamp);
  }
  if (extractedNetQty) {
    mergedFields.net_quantity = makeEvidence('net_quantity', extractedNetQty, timestamp);
  }
  if (extractedBatchCode) {
    mergedFields.batch_number = makeEvidence('batch_number', extractedBatchCode, timestamp);
  }
  if (extractedMfgDate) {
    mergedFields.mfg_or_pkd_date = makeEvidence('mfg_or_pkd_date', extractedMfgDate, timestamp);
  }
  if (extractedExpiryDate) {
    mergedFields.expiry_or_best_before = makeEvidence('expiry_or_best_before', extractedExpiryDate, timestamp);
  }
  if (extractedManufacturer) {
    mergedFields.manufacturer = makeEvidence('manufacturer', extractedManufacturer, timestamp);
  }

  const syntheticOcrResult: PackagingOCRResult = {
    packaging_identification_status: detectedText ? 'PACKAGING_IMAGE_FOUND' : 'PACKAGING_IMAGE_UNCERTAIN',
    compliance_status: hfOcr.compliance_status || 'UNASSESSED',
    candidates_inspected_count: 1,
    packaging_images_count: 1,
    ocr_executed_count: detectedText ? 1 : 0,
    zero_penalty_applied: true,
    counterfeit_probability: null,
    primary_packaging_image: null,
    ocr_engine_provenance: null,
    raw_ocr_text: detectedText || null,
    statutory_fields_extracted_count: Object.keys(mergedFields).length,
    sku_or_model: extractedModelNumber,
    fields: mergedFields,
    per_image_results: [],
    legal_disclaimer: 'Zero-penalty evidentiary statutory extraction.',
    timestamp,
  };

  let listingConflicts: ListingPackagingConflicts | undefined = hfOcr.listing_conflicts;
  if (!listingConflicts) {
    listingConflicts = evaluateListingPackagingConflicts({
      title: params.productTitle || 'Product Inspection Item',
      brand: params.canonicalBrand || 'Generic',
      listingMrp: typeof params.listingMrp === 'number' && params.listingMrp > 0 ? params.listingMrp : null,
      observedPrice: null,
      ocrResult: syntheticOcrResult,
      referenceTimestampIso: timestamp,
    });
  }

  let complianceStatus = hfOcr.compliance_status || 'UNASSESSED';
  if (listingConflicts.mrp_status === 'MATCH') {
    complianceStatus = 'COMPLIANT_MATCH';
  } else if (
    listingConflicts.mrp_status === 'MISMATCH_LOWER_PACK_MRP' ||
    listingConflicts.mrp_status === 'MISMATCH_HIGHER_PACK_MRP'
  ) {
    complianceStatus = 'MRP_DISCREPANCY_OBSERVED';
  } else if (Object.keys(mergedFields).length > 0 && /UNASSESSED|NOT_ASSESSED/i.test(complianceStatus)) {
    complianceStatus = 'TEXT_EXTRACTED_SUCCESSFULLY';
  }

  return {
    ...hfOcr,
    compliance_status: complianceStatus,
    extracted_brand: extractedBrand,
    extracted_product_name: extractedProductName,
    extracted_model_number: extractedModelNumber,
    extracted_mrp: extractedMrp,
    extracted_net_quantity: extractedNetQty,
    extracted_batch_code: extractedBatchCode,
    extracted_mfg_date: extractedMfgDate,
    extracted_expiry_date: extractedExpiryDate,
    extracted_manufacturer: extractedManufacturer,
    statutory_fields_extracted_count:
      typeof hfOcr.statutory_fields_extracted_count === 'number' && hfOcr.statutory_fields_extracted_count > Object.keys(mergedFields).length
        ? hfOcr.statutory_fields_extracted_count
        : Object.keys(mergedFields).length,
    statutory_fields: Object.keys(mergedFields).length > 0 ? mergedFields : hfStatutory,
    listing_conflicts: listingConflicts,
  };
}
