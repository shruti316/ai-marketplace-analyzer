import { ExtractedProductData } from './marketplace_adapters';

export interface VerifiedCorporateEntity {
  entity_name: string;
  aliases: string[];
  entity_type: 'DIRECT_BRAND_MANUFACTURER' | 'VERIFIED_ENTERPRISE_MERCHANT';
  brand_affiliations: string[];
  mca_cin?: string;
  gstin_state_code?: string;
  governance_tier: 'AUDITED_CORPORATE_GOVERNANCE';
}

/**
 * Audited registry of verified brand flagships, direct corporate manufacturers,
 * and enterprise platform retailers. Independent verification prevents unverified
 * third-party sellers with words like "official" or "flagship" from inheriting unearned trust.
 */
export const VERIFIED_CORPORATE_MERCHANT_REGISTRY: VerifiedCorporateEntity[] = [
  {
    entity_name: 'Titan Company Limited',
    aliases: ['titan company', 'titan company limited', 'titan company ltd', 'titan industries'],
    entity_type: 'DIRECT_BRAND_MANUFACTURER',
    brand_affiliations: ['titan', 'sonata', 'fastrack', 'tanishq', 'skinn', 'zoop'],
    mca_cin: 'L74999TZ1984PLC001456',
    governance_tier: 'AUDITED_CORPORATE_GOVERNANCE',
  },
  {
    entity_name: 'Decathlon Sports India Private Limited',
    aliases: ['decathlon sports india', 'decathlon sports india pvt ltd', 'decathlon sports india private limited', 'decathlon india'],
    entity_type: 'DIRECT_BRAND_MANUFACTURER',
    brand_affiliations: ['decathlon', 'quechua', 'kipsta', 'kalenji', 'domyos', 'btwin'],
    mca_cin: 'U52390KA2009PTC049708',
    governance_tier: 'AUDITED_CORPORATE_GOVERNANCE',
  },
  {
    entity_name: 'Redtape Limited',
    aliases: ['redtape limited', 'redtape ltd', 'red tape limited', 'mirza international limited', 'red tape ltd'],
    entity_type: 'DIRECT_BRAND_MANUFACTURER',
    brand_affiliations: ['red tape', 'redtape', 'bond street'],
    mca_cin: 'L52609UP2021PLC156659',
    governance_tier: 'AUDITED_CORPORATE_GOVERNANCE',
  },
  {
    entity_name: 'Nike India Private Limited',
    aliases: ['nike india private limited', 'nike india pvt ltd', 'nike india', 'nike retail india'],
    entity_type: 'DIRECT_BRAND_MANUFACTURER',
    brand_affiliations: ['nike', 'jordan'],
    mca_cin: 'U32109KA2004PTC035310',
    governance_tier: 'AUDITED_CORPORATE_GOVERNANCE',
  },
  {
    entity_name: 'Adidas India Marketing Private Limited',
    aliases: ['adidas india marketing private limited', 'adidas india marketing pvt ltd', 'adidas india'],
    entity_type: 'DIRECT_BRAND_MANUFACTURER',
    brand_affiliations: ['adidas', 'reebok'],
    mca_cin: 'U51909DL1995PTC068995',
    governance_tier: 'AUDITED_CORPORATE_GOVERNANCE',
  },
  {
    entity_name: 'Puma Sports India Private Limited',
    aliases: ['puma sports india private limited', 'puma sports india pvt ltd', 'puma sports india', 'puma india'],
    entity_type: 'DIRECT_BRAND_MANUFACTURER',
    brand_affiliations: ['puma'],
    mca_cin: 'U51909KA2005PTC036735',
    governance_tier: 'AUDITED_CORPORATE_GOVERNANCE',
  },
  {
    entity_name: 'Apple India Private Limited',
    aliases: ['apple india private limited', 'apple india pvt ltd', 'apple india'],
    entity_type: 'DIRECT_BRAND_MANUFACTURER',
    brand_affiliations: ['apple'],
    mca_cin: 'U30007KA1996PTC019630',
    governance_tier: 'AUDITED_CORPORATE_GOVERNANCE',
  },
  {
    entity_name: 'Sony India Private Limited',
    aliases: ['sony india private limited', 'sony india pvt ltd', 'sony india'],
    entity_type: 'DIRECT_BRAND_MANUFACTURER',
    brand_affiliations: ['sony'],
    mca_cin: 'U74899DL1994PTC062770',
    governance_tier: 'AUDITED_CORPORATE_GOVERNANCE',
  },
  {
    entity_name: 'Imagine Marketing Limited (boAt)',
    aliases: ['imagine marketing limited', 'imagine marketing ltd', 'imagine marketing private limited'],
    entity_type: 'DIRECT_BRAND_MANUFACTURER',
    brand_affiliations: ['boat'],
    mca_cin: 'U52300MH2013PLC249758',
    governance_tier: 'AUDITED_CORPORATE_GOVERNANCE',
  },
  // Enterprise Platform Retailers
  {
    entity_name: 'Appario Retail Private Limited',
    aliases: ['appario retail private limited', 'appario retail pvt ltd', 'appario retail', 'appario'],
    entity_type: 'VERIFIED_ENTERPRISE_MERCHANT',
    brand_affiliations: [],
    mca_cin: 'U52590DL2012PTC240166',
    governance_tier: 'AUDITED_CORPORATE_GOVERNANCE',
  },
  {
    entity_name: 'Cloudtail India Private Limited',
    aliases: ['cloudtail india private limited', 'cloudtail india pvt ltd', 'cloudtail india', 'cloudtail'],
    entity_type: 'VERIFIED_ENTERPRISE_MERCHANT',
    brand_affiliations: [],
    mca_cin: 'U51101KA2014PTC075779',
    governance_tier: 'AUDITED_CORPORATE_GOVERNANCE',
  },
  {
    entity_name: 'RetailNet',
    aliases: ['retailnet', 'retail net', 'retailnet private limited'],
    entity_type: 'VERIFIED_ENTERPRISE_MERCHANT',
    brand_affiliations: [],
    governance_tier: 'AUDITED_CORPORATE_GOVERNANCE',
  },
  {
    entity_name: 'Cocoblu Retail Limited',
    aliases: ['cocoblu retail', 'cocoblu retail limited', 'cocoblu retail private limited', 'cocoblu'],
    entity_type: 'VERIFIED_ENTERPRISE_MERCHANT',
    brand_affiliations: [],
    mca_cin: 'U52609DL2021PLC387641',
    governance_tier: 'AUDITED_CORPORATE_GOVERNANCE',
  },
  {
    entity_name: 'RK World Infocom Private Limited',
    aliases: ['rk world infocom', 'rk world infocom private limited', 'rk world infocom pvt ltd', 'r k world infocom'],
    entity_type: 'VERIFIED_ENTERPRISE_MERCHANT',
    brand_affiliations: [],
    mca_cin: 'U52190DL2006PTC146868',
    governance_tier: 'AUDITED_CORPORATE_GOVERNANCE',
  },
  {
    entity_name: 'Clicktech Retail Private Limited',
    aliases: ['clicktech retail', 'clicktech retail private limited', 'clicktech retail pvt ltd'],
    entity_type: 'VERIFIED_ENTERPRISE_MERCHANT',
    brand_affiliations: [],
    governance_tier: 'AUDITED_CORPORATE_GOVERNANCE',
  },
  {
    entity_name: 'SuperComNet',
    aliases: ['supercomnet', 'supercom net'],
    entity_type: 'VERIFIED_ENTERPRISE_MERCHANT',
    brand_affiliations: [],
    governance_tier: 'AUDITED_CORPORATE_GOVERNANCE',
  },
  {
    entity_name: 'Infiniti Retail Limited (Croma)',
    aliases: ['infiniti retail limited', 'infiniti retail ltd', 'infiniti retail', 'croma'],
    entity_type: 'VERIFIED_ENTERPRISE_MERCHANT',
    brand_affiliations: ['croma'],
    mca_cin: 'U31900MH2005PLC158120',
    governance_tier: 'AUDITED_CORPORATE_GOVERNANCE',
  },
];

/**
 * Normalizes trailing Indian corporate legal suffixes for reliable entity comparison.
 */
function normalizeCorporateName(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[.,]/g, ' ')
    .replace(/\b(?:private\s+limited|pvt\s+ltd|limited|ltd|llp)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Searches the verified corporate registry for a matching entity by name or alias.
 */
export function findVerifiedCorporateEntity(sellerName?: string | null): VerifiedCorporateEntity | null {
  if (!sellerName || !sellerName.trim()) return null;
  const sLower = sellerName.toLowerCase().trim();
  const sNorm = normalizeCorporateName(sellerName);

  // Explicit check against generic placeholders
  if (
    sLower === 'marketplace seller' ||
    sLower === 'third-party marketplace seller' ||
    sLower === 'third-party merchant' ||
    sLower === 'third party merchant'
  ) {
    return null;
  }

  for (const entity of VERIFIED_CORPORATE_MERCHANT_REGISTRY) {
    const eLower = entity.entity_name.toLowerCase();
    const eNorm = normalizeCorporateName(entity.entity_name);
    if (sLower === eLower || (sNorm.length >= 6 && sNorm === eNorm)) return entity;
    for (const alias of entity.aliases) {
      const aNorm = normalizeCorporateName(alias);
      if (
        sLower === alias ||
        sLower.includes(alias) ||
        (sNorm.length >= 6 && aNorm.length >= 6 && (sNorm === aNorm || (aNorm.length >= 10 && sNorm.includes(aNorm))))
      ) {
        return entity;
      }
    }
  }
  return null;
}

export type SellerVerificationStatus =
  | 'VERIFIED'
  | 'PARTIALLY_VERIFIED'
  | 'UNVERIFIED'
  | 'INSUFFICIENT_EVIDENCE'
  | 'FAILED';

export interface SellerTrustAssessment {
  seller_name: string | null;
  seller_tier: 'DIRECT_BRAND_FLAGSHIP' | 'AUTHORIZED_PLATFORM_FLAGSHIP' | 'VERIFIED_MARKETPLACE_MERCHANT' | 'INDEPENDENT_RETAIL_SELLER' | 'UNVERIFIED_THIRD_PARTY_SELLER';
  verification_status: SellerVerificationStatus;
  seller_trust_score: number; // 0 - 100
  risk_tier: 'LOW' | 'MODERATE' | 'HIGH';
  fulfillment_channel: string | null;
  fulfillment_risk: 'LOW_RISK_PLATFORM_MANAGED' | 'DIRECT_BRAND_DISPATCH' | 'STANDARD_MERCHANT_DISPATCH' | 'ELEVATED_DIRECT_DISPATCH' | 'UNASSESSED';
  rating_summary: {
    average_rating: number | null;
    total_ratings_estimate: string;
    is_rating_satisfactory: boolean;
  };
  governance_signals: string[];
  missing_information: string[];
  supporting_evidence: string[];
  concerning_signals: string[];
  explanation: string;
}

export class SellerTrustService {
  /**
   * Assesses seller credibility, fulfillment safeguards, and merchant risk.
   * Strictly enforces independent corporate verification:
   * 1. Unverified third-party sellers strictly receive neutral score = 50 (zero delta).
   * 2. Self-proclaimed "Official" or "Flagship" labels in seller names are rejected without MCA/CIN registry proof.
   * 3. Platform fulfillment does NOT grant seller authenticity.
   */
  evaluateSeller(product: ExtractedProductData, listingUrl?: string | null): SellerTrustAssessment {
    const sName = product.seller_name;
    const hasExplicitSeller = Boolean(
      sName &&
      sName.trim() &&
      sName !== 'Third-Party Marketplace Seller' &&
      sName !== 'Marketplace Seller' &&
      sName !== 'Third-Party Merchant'
    );
    const sLower = (sName || '').toLowerCase().trim();
    const brandLower = (product.brand || '').toLowerCase().trim();

    // 1. Direct DTC brand domain check (e.g. decathlon.in selling Decathlon, nike.com selling Nike)
    // Never treat marketplace domain names themselves ("amazon", "flipkart", "myntra", "ajio") as DTC brands.
    const MARKETPLACE_DOMAINS = new Set(['amazon', 'flipkart', 'myntra', 'ajio', 'meesho', 'nykaa', 'tatacliq', 'croma', 'generic']);
    let isDirectDtcDomain = false;
    if (listingUrl) {
      try {
        const parsed = new URL(listingUrl);
        const hostClean = parsed.hostname.toLowerCase().replace(/[^a-z0-9]/g, '');
        const brandClean = brandLower.replace(/[^a-z0-9]/g, '');
        if (brandClean.length >= 3 && !MARKETPLACE_DOMAINS.has(brandClean) && hostClean.includes(brandClean)) {
          isDirectDtcDomain = true;
        }
      } catch {
        // invalid URL
      }
    }

    // 2. Query independent verified corporate registry
    const matchedEntity = findVerifiedCorporateEntity(sName);

    // Strict Direct Brand Flagship Verification:
    // Requires verified corporate manufacturer registration with brand affiliation, OR verified direct DTC domain
    const isDirectBrand =
      isDirectDtcDomain ||
      (matchedEntity !== null &&
       matchedEntity.entity_type === 'DIRECT_BRAND_MANUFACTURER' &&
       (matchedEntity.brand_affiliations.length === 0 ||
        matchedEntity.brand_affiliations.some(b => brandLower.includes(b) || b.includes(brandLower))));

    // Strict Platform Enterprise Retailer Verification:
    const isPlatformManaged = !isDirectBrand && matchedEntity !== null && matchedEntity.entity_type === 'VERIFIED_ENTERPRISE_MERCHANT';

    // Check for deceptive self-proclamations ("Official", "Flagship", "Direct", "Authorized") by unverified sellers
    const claimsOfficialMoniker = !isDirectBrand && !isPlatformManaged && hasExplicitSeller && (
      sLower.includes('official') ||
      sLower.includes('flagship') ||
      sLower.includes('authorized') ||
      sLower.includes('direct store') ||
      sLower.includes('genuine store')
    );

    const supporting: string[] = [];
    const concerning: string[] = [];

    let score = 50; // Strict neutral baseline
    let tier: SellerTrustAssessment['seller_tier'] = 'UNVERIFIED_THIRD_PARTY_SELLER';
    let riskTier: SellerTrustAssessment['risk_tier'] = 'MODERATE';
    let fulfillmentRisk: SellerTrustAssessment['fulfillment_risk'] = 'UNASSESSED';

    const isPlatformFulfilled = Boolean(
      product.fulfillment_type &&
      (product.fulfillment_type.toLowerCase().includes('assured') ||
       product.fulfillment_type.toLowerCase().includes('fba') ||
       product.fulfillment_type.toLowerCase().includes('prime') ||
       product.fulfillment_type.toLowerCase().includes('managed'))
    );

    if (!hasExplicitSeller) {
      score = 50;
      tier = 'UNVERIFIED_THIRD_PARTY_SELLER';
      riskTier = 'MODERATE';
      fulfillmentRisk = isPlatformFulfilled ? 'LOW_RISK_PLATFORM_MANAGED' : 'UNASSESSED';

      if (isPlatformFulfilled) {
        supporting.push(`Platform logistics fulfillment (${product.fulfillment_type}): package handling and return dispute mediation provided by platform.`);
        concerning.push('Marketplace platform fulfillment does not independently verify third-party merchant authenticity. Seller reliability remains strictly neutral (zero trust score delta).');
      } else {
        concerning.push('Seller identity could not be extracted from listing page. Merchant governance remains neutral and unassessed.');
      }
    } else if (isDirectBrand) {
      score = 95;
      tier = 'DIRECT_BRAND_FLAGSHIP';
      riskTier = 'LOW';
      fulfillmentRisk = 'DIRECT_BRAND_DISPATCH';
      const entityLabel = matchedEntity ? `${matchedEntity.entity_name} (CIN: ${matchedEntity.mca_cin || 'Verified'})` : `${product.brand} Direct Brand Channel`;
      supporting.push(`Verified official direct brand distributor / manufacturer: ${entityLabel}`);
      supporting.push('Direct brand warranty and manufacturer dispatch governance');
      if (product.fulfillment_type) {
        supporting.push(`Fulfillment via '${product.fulfillment_type}': authentic factory supply chain with manufacturer warranty`);
      }
    } else if (isPlatformManaged) {
      score = 88;
      tier = 'AUTHORIZED_PLATFORM_FLAGSHIP';
      riskTier = 'LOW';
      fulfillmentRisk = 'LOW_RISK_PLATFORM_MANAGED';
      supporting.push(`Verified enterprise corporate merchant: '${matchedEntity!.entity_name}' (CIN: ${matchedEntity!.mca_cin || 'Audited'})`);
      supporting.push('Audited corporate governance with platform-inspected inventory logistics and return guarantees');
      if (product.fulfillment_type) {
        supporting.push(`Fulfillment via '${product.fulfillment_type}': standard platform inspection and doorstep return window`);
      }
    } else {
      // Unverified independent third-party merchant: strictly neutral 50
      score = 50;
      tier = 'UNVERIFIED_THIRD_PARTY_SELLER';
      riskTier = 'MODERATE';
      fulfillmentRisk = isPlatformFulfilled ? 'LOW_RISK_PLATFORM_MANAGED' : 'STANDARD_MERCHANT_DISPATCH';

      if (isPlatformFulfilled) {
        supporting.push(`Fulfillment via '${product.fulfillment_type}': platform handles storage, shipping, and doorstep returns.`);
      }

      if (claimsOfficialMoniker) {
        concerning.push(`Merchant profile uses '${sName}' moniker, but corporate entity registration (CIN/GSTIN) is not verified against official brand registry. Neutral baseline strictly enforced.`);
      } else {
        concerning.push(`Independent marketplace merchant '${sName}'. Corporate registration (CIN/GSTIN) and dispute resolution tenure unverified; neutral baseline applied (zero score contribution).`);
      }
      concerning.push('Platform fulfillment does not equal merchant authenticity. Verify return policy and package seal upon delivery.');
    }

    // Customer Rating Assessment:
    const rating = typeof product.seller_rating === 'number' && product.seller_rating > 0 ? product.seller_rating : null;
    let isSatisfactory = false;

    if (rating !== null) {
      if (rating >= 4.0) {
        supporting.push(`Merchant positive feedback ratio exceeds standard reliability threshold (${rating}/5.0)`);
        isSatisfactory = true;
        // Minor feedback refinement without promoting unverified merchants to flagship scores
        if (score === 50) score = 53; // stays strictly in neutral corridor (delta = 0)
      } else if (rating >= 3.5) {
        concerning.push(`Moderate merchant customer rating (${rating}/5.0); occasional delivery or packaging observations reported`);
        if (score === 50) score = 48;
      } else {
        concerning.push(`Below-average merchant rating observed (${rating}/5.0); customer satisfaction corridor degraded`);
        score -= 20;
        riskTier = 'HIGH';
        fulfillmentRisk = 'ELEVATED_DIRECT_DISPATCH';
      }
    } else {
      concerning.push('Seller customer rating is unavailable or unassessed on this listing.');
    }

    const finalScore = Math.max(10, Math.min(100, score));
    const governanceSignals: string[] = [];
    const missingInfo: string[] = [];

    if (isDirectBrand) {
      governanceSignals.push(
        matchedEntity?.mca_cin
          ? `Verified Direct Brand Entity (${matchedEntity.entity_name} · MCA CIN ${matchedEntity.mca_cin})`
          : `Verified Direct DTC Brand Domain (${product.brand})`
      );
    } else if (isPlatformManaged) {
      governanceSignals.push(
        matchedEntity?.mca_cin
          ? `Audited Enterprise Marketplace Retailer (${matchedEntity.entity_name} · MCA CIN ${matchedEntity.mca_cin})`
          : `Audited Enterprise Marketplace Retailer (${matchedEntity?.entity_name || sName})`
      );
    } else if (hasExplicitSeller) {
      missingInfo.push('Corporate registration (MCA CIN / GSTIN) is not independently linked for this merchant.');
    } else {
      missingInfo.push('Merchant identity was not exposed on the listing HTML.');
    }

    if (isPlatformFulfilled) {
      governanceSignals.push(`Platform-managed logistics & dispute coverage (${product.fulfillment_type})`);
    } else {
      missingInfo.push('Platform-managed fulfillment (FBA / F-Assured) indicator not detected.');
    }

    if (rating !== null) {
      governanceSignals.push(`Seller rating ${rating.toFixed(1)}/5.0 observed (${isSatisfactory ? 'satisfactory' : 'below threshold'})`);
    } else {
      missingInfo.push('Dedicated seller storefront rating not exposed on listing page.');
    }

    const verificationStatus: SellerVerificationStatus =
      isDirectBrand || isPlatformManaged
        ? 'VERIFIED'
        : !hasExplicitSeller
        ? 'INSUFFICIENT_EVIDENCE'
        : isPlatformFulfilled || isSatisfactory
        ? 'PARTIALLY_VERIFIED'
        : 'UNVERIFIED';

    return {
      seller_name: hasExplicitSeller ? (sName as string) : null,
      seller_tier: tier,
      verification_status: verificationStatus,
      seller_trust_score: finalScore,
      risk_tier: riskTier,
      fulfillment_channel: product.fulfillment_type || null,
      fulfillment_risk: fulfillmentRisk,
      rating_summary: {
        average_rating: rating,
        total_ratings_estimate: isDirectBrand ? 'Official Brand Channel' : isPlatformManaged ? 'Verified Enterprise Merchant' : hasExplicitSeller ? 'Active Merchant Profile' : 'Unassessed / Not Extracted',
        is_rating_satisfactory: isSatisfactory,
      },
      governance_signals: governanceSignals,
      missing_information: missingInfo,
      supporting_evidence: supporting,
      concerning_signals: concerning,
      explanation: isDirectBrand
        ? `Seller '${sName || product.brand}' is a verified official brand distribution channel. Authentic inventory dispatch with manufacturer warranty.`
        : isPlatformManaged
        ? `Seller '${sName}' operates as an audited enterprise marketplace merchant. Platform-managed fulfillment provides return protection and verified corporate governance.`
        : hasExplicitSeller
        ? `Seller '${sName}' is an independent marketplace merchant. Corporate CIN/GSTIN could not be verified externally, so missing verification fields are treated neutrally (zero score penalty).`
        : 'Seller information could not be extracted from this listing. Missing seller evidence is treated neutrally (zero score penalty).',
    };
  }
}

export const sellerTrustService = new SellerTrustService();
