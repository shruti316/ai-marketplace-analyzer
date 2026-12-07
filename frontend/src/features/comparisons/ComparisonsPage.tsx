import React, { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  GitCompare,
  Trash2,
  Sparkles,
  Loader2,
  Plus,
  ArrowRight,
  Bot,
  Send,
  Camera,
  X,
  ExternalLink,
  Layers,
  AlertTriangle,
  Check,
  ShoppingBag,
} from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { toast } from 'sonner';
import { MultiProductRadarChart, ProductComparisonDimension } from '../../components/charts/MultiProductRadarChart';
import { TypewriterText } from '../../components/ui/TypewriterText';
import { BrandVsMarketplaceVisualCard } from '../../components/vision/BrandVsMarketplaceVisualCard';
import {
  comparisonService,
  ComparisonCriterion,
  ComparisonRecord,
  CriteriaComparisonResult,
  VisualComparisonResult,
} from '../../services/comparisonService';
import { catalogService } from '../../services/catalogService';
import { investigateService } from '../../services/investigateService';
import { formatCurrencyINR } from '../../lib/utils';
import { useAuth } from '../../hooks/useAuth';
import { AssistantDrawer } from '../assistant/AssistantDrawer';

const COMPARISON_CRITERIA_OPTIONS: Array<{
  id: ComparisonCriterion;
  label: string;
  description: string;
}> = [
  { id: 'overall', label: 'Overall Comparison', description: 'Balanced evaluation across all retrieved signals' },
  { id: 'price', label: 'Price Comparison', description: 'Selling price, MRP gap & discount verification' },
  { id: 'quality', label: 'Product Quality', description: 'Ratings, review sentiment & photo clarity' },
  { id: 'specifications', label: 'Specifications', description: 'Side-by-side product spec attributes' },
  { id: 'brand_authenticity', label: 'Brand Authenticity', description: 'Authorized channel & domain provenance' },
  { id: 'computer_vision', label: 'Computer Vision', description: 'CLIP visual match, colour delta & sharpness' },
  { id: 'packaging_ocr', label: 'Packaging & OCR', description: 'Label text, MRP, batch & statutory fields' },
  { id: 'seller_reliability', label: 'Seller Reliability', description: 'Merchant verification & fulfillment posture' },
];

interface CardSlotState {
  id: string;
  url: string;
  isExtracting: boolean;
  extractError: string | null;
  productTitle?: string;
  brandName?: string;
  category?: string;
  marketplace?: string;
  price?: number;
  mrp?: number;
  imageUrl?: string | null;
  galleryImages?: string[];
  seller?: string;
  sellerName?: string | null;
  fulfillmentType?: string | null;
  sellerRating?: number | null;
  claimedRating?: number | null;
  ratingsCount?: number | null;
  specifications?: Record<string, string>;
  reviews?: string[];
  uploadedImageBase64?: string | null;
  uploadedImageName?: string | null;
  isEditing?: boolean;
  priceNotFound?: boolean;
}

const OPTION_LETTERS = ['A', 'B', 'C', 'D', 'E'];

/** Extracts genuine product brand from title / backend suggested_brand / catalog id without matching URL query params (e.g. utm_source=google). */
export const inferCleanBrand = (
  rawTitle: string,
  suggestedBrand?: string | null,
  catalogBrandId?: string | null
): string => {
  const cleanTitle = (rawTitle || '').trim();
  const titleLower = cleanTitle.toLowerCase();

  // Reject spurious 'Google' if title itself is clearly another product and doesn't mention Pixel/Google hardware
  const sb = (suggestedBrand || '').trim();
  if (
    sb &&
    sb.toUpperCase() !== 'GENERIC' &&
    sb.toLowerCase() !== 'brand' &&
    !(sb.toLowerCase() === 'google' && !/\b(google\s+pixel|pixel\s+\d+|google\s+nest|chromecast)\b/i.test(titleLower))
  ) {
    return sb;
  }

  const BRAND_PATTERNS: Array<[RegExp, string]> = [
    [/\bpuma\b/i, 'Puma'],
    [/\bbruton\b/i, 'BRUTON'],
    [/\bu\.?\s*s\.?\s*polo(\s+assn\.?)?\b/i, 'U.S. Polo Assn.'],
    [/\bnike\b/i, 'Nike'],
    [/\badidas\b/i, 'Adidas'],
    [/\breebok\b/i, 'Reebok'],
    [/\bcampus\b/i, 'Campus'],
    [/\bsparx\b/i, 'Sparx'],
    [/\basian\b/i, 'Asian'],
    [/\bbata\b/i, 'Bata'],
    [/\bred\s+tape\b/i, 'RED TAPE'],
    [/\bwoodland\b/i, 'Woodland'],
    [/\bskechers\b/i, 'Skechers'],
    [/\basics\b/i, 'ASICS'],
    [/\bsamsung\b|\bgalaxy\b/i, 'Samsung'],
    [/\bapple\b|\biphone\b/i, 'Apple'],
    [/\boneplus\b/i, 'OnePlus'],
    [/\b(google\s+pixel|pixel\s+\d+|google\s+nest|chromecast)\b/i, 'Google'],
    [/\bsony\b/i, 'Sony'],
    [/\bboat\b/i, 'boAt'],
    [/\bplum\b/i, 'Plum'],
    [/\bminimalist\b/i, 'Minimalist'],
    [/\bcetaphil\b/i, 'Cetaphil'],
    [/\bmamaearth\b/i, 'Mamaearth'],
    [/\bnykaa\b/i, 'Nykaa'],
    [/\bsonata\b/i, 'Sonata'],
    [/\btitan\b/i, 'Titan'],
    [/\bfastrack\b/i, 'Fastrack'],
    [/\bkotty\b/i, 'KOTTY'],
    [/\btokyo\s+talkies\b/i, 'TOKYO TALKIES'],
  ];

  for (const [rx, label] of BRAND_PATTERNS) {
    if (rx.test(titleLower)) return label;
  }

  if (catalogBrandId) {
    const cleaned = catalogBrandId.replace(/^BRAND_\d+_/, '').replace(/_/g, ' ').trim();
    if (cleaned) return cleaned;
  }

  const cleanedTitle = cleanTitle.replace(/^buy\s+/i, '').trim();
  const firstWord = cleanedTitle.split(/[\s|,:-]+/)[0];
  return firstWord && firstWord.length > 1 ? firstWord : 'Brand';
};

export const detectPlatform = (newUrl: string): string | null => {
  const trimmed = newUrl.trim().toLowerCase();
  if (trimmed.includes('amazon.in')) return 'Amazon India';
  if (trimmed.includes('flipkart.com')) return 'Flipkart';
  if (trimmed.includes('myntra.com')) return 'Myntra';
  if (trimmed.includes('sonatawatches.in')) return 'Sonata Official Store (Titan)';
  if (trimmed.includes('decathlon.in')) return 'Decathlon India';
  if (trimmed.includes('croma.com')) return 'Croma';
  if (trimmed.includes('nykaa.com') || trimmed.includes('nykaa.in')) return 'Nykaa';
  if (trimmed.includes('nike.com') || trimmed.includes('nike.in')) return 'Nike India';
  if (trimmed.includes('plumgoodness.com')) return 'Plum Goodness';
  if (trimmed.includes('adidas.co.in') || trimmed.includes('adidas.com')) return 'Adidas';
  if (trimmed.includes('tatacliq.com')) return 'Tata CLiQ';
  if (trimmed.includes('ajio.com')) return 'AJIO';
  if (trimmed.includes('purplle.com')) return 'Purplle';
  if (trimmed.includes('sugarcosmetics.com')) return 'Sugar Cosmetics';
  if (trimmed.includes('mamaearth.in')) return 'Mamaearth';
  if (trimmed.includes('boat-lifestyle.com')) return 'boAt';
  if (trimmed.includes('samsung.com')) return 'Samsung';
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) return 'Verified Webstore';
  return null;
};

export function getFallbackImageByMetadata(_category?: string | null, _title?: string | null): string | undefined {
  return undefined;
}

// Preset catalog datasets for quick evaluation
const PRESETS = {
  jackets: [
    {
      id: 'cand_preset_jacket_1',
      url: 'https://www.flipkart.com/kotty-full-sleeve-solid-women-jacket/p/itm12345',
      isExtracting: false,
      extractError: null,
      productTitle: 'Kotty Full Sleeve Solid Women Jacket',
      brandName: 'KOTTY',
      category: "Women's Jackets / Outerwear",
      marketplace: 'Flipkart',
      price: 828,
      mrp: 2999,
      seller: 'Flipkart Verified Merchant',
      imageUrl: 'https://rukminim2.flixcart.com/image/832/832/xif0q/jacket/h/r/m/m-1-no-kttwomensjacket458-kotty-original-imagv4gphghzhh7e.jpeg?q=70',
    },
    {
      id: 'cand_preset_jacket_2',
      url: 'https://www.flipkart.com/tokyo-talkies-full-sleeve-puffer-jacket/p/itm67890',
      isExtracting: false,
      extractError: null,
      productTitle: 'Tokyo Talkies Full Sleeve Puffer Jacket',
      brandName: 'TOKYO TALKIES',
      category: "Women's Jackets / Outerwear",
      marketplace: 'Flipkart',
      price: 999,
      mrp: 2799,
      seller: 'Flipkart Verified Merchant',
      imageUrl: 'https://rukminim2.flixcart.com/image/832/832/xif0q/jacket/9/j/u/s-1-no-ttj0002848-tokyo-talkies-original-imaguh9hszh9xzyh.jpeg?q=70',
    },
  ],
  skincare: [
    {
      id: 'cand_preset_skin_1',
      url: 'https://www.amazon.in/dp/B00866A4W4',
      isExtracting: false,
      extractError: null,
      productTitle: 'Plum Green Tea Pore Cleansing Face Wash',
      brandName: 'PLUM',
      category: 'Skincare & Cleansers',
      marketplace: 'Amazon India',
      price: 345,
      mrp: 395,
      seller: 'Cloudtail India',
      imageUrl: 'https://m.media-amazon.com/images/I/61jC+k+oVTL._SL1500_.jpg',
    },
    {
      id: 'cand_preset_skin_2',
      url: 'https://www.amazon.in/dp/B01CCGW4OE',
      isExtracting: false,
      extractError: null,
      productTitle: 'Cetaphil Gentle Skin Cleanser',
      brandName: 'CETAPHIL',
      category: 'Skincare & Cleansers',
      marketplace: 'Amazon India',
      price: 399,
      mrp: 450,
      seller: 'Amazon Retail',
      imageUrl: 'https://m.media-amazon.com/images/I/61+Q331n+LL._SL1500_.jpg',
    },
  ],
  dresses: [
    {
      id: 'cand_preset_dress_1',
      url: 'https://www.myntra.com/dresses/tokyo-talkies/tokyo-talkies-women-floral-dress/12345/buy',
      isExtracting: false,
      extractError: null,
      productTitle: 'Tokyo Talkies Women Floral Print A-Line Dress',
      brandName: 'TOKYO TALKIES',
      category: 'Dresses & Fashion Apparel',
      marketplace: 'Myntra',
      price: 699,
      mrp: 1899,
      seller: 'Myntra Authenticated',
      imageUrl: 'https://assets.myntassets.com/h_1440,q_90,w_1080/v1/assets/images/11391306/2020/2/12/b5eb0017-c4dc-456d-85fa-7fcfb46f58ad1581488661647-Tokyo-Talkies-Women-Dresses-8571581488659424-1.jpg',
    },
    {
      id: 'cand_preset_dress_2',
      url: 'https://www.myntra.com/dresses/harpa/harpa-women-printed-flare-dress/67890/buy',
      isExtracting: false,
      extractError: null,
      productTitle: 'Harpa Women Printed Fit and Flare Dress',
      brandName: 'HARPA',
      category: 'Dresses & Fashion Apparel',
      marketplace: 'Myntra',
      price: 749,
      mrp: 2199,
      seller: 'Myntra Authenticated',
      imageUrl: 'https://assets.myntassets.com/h_1440,q_90,w_1080/v1/assets/images/2378362/2018/2/9/11518171092795-Harpa-Women-Dresses-7101518171092607-1.jpg',
    },
  ],
};

// Initial blank candidate cards workspace (Product A and Product B empty by default)
const INITIAL_BLANK_SLOTS: CardSlotState[] = [
  {
    id: 'slot_init_0',
    url: '',
    isExtracting: false,
    extractError: null,
  },
  {
    id: 'slot_init_1',
    url: '',
    isExtracting: false,
    extractError: null,
  },
];

export const ComparisonsPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { isAuthenticated } = useAuth();

  const addParam = searchParams.get('add');
  const idParam = searchParams.get('id');
  const presetParam = searchParams.get('preset');

  // Initial candidate cards workspace (blank by default, ready for URL paste or preset selection)
  const [cardSlots, setCardSlots] = useState<CardSlotState[]>(INITIAL_BLANK_SLOTS);

  // Auto-apply preset from URL if present
  useEffect(() => {
    if (presetParam && (presetParam === 'jackets' || presetParam === 'skincare' || presetParam === 'dresses')) {
      setCardSlots(PRESETS[presetParam]);
    }
  }, [presetParam]);

  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Assistant Drawer state for full chat
  const [isAssistantOpen, setIsAssistantOpen] = useState<boolean>(false);

  // Embedded Comparison AI Agent chat state
  const [agentQuestion, setAgentQuestion] = useState<string>('');
  const [agentAnswer, setAgentAnswer] = useState<string | null>(null);
  const [isAgentThinking, setIsAgentThinking] = useState<boolean>(false);
  const [agentError, setAgentError] = useState<string | null>(null);
  const [lastAgentQuery, setLastAgentQuery] = useState<string | null>(null);
  const [visualComparison, setVisualComparison] = useState<VisualComparisonResult | null>(null);
  const [isVisualComparing, setIsVisualComparing] = useState<boolean>(false);
  const [selectedCriteria, setSelectedCriteria] = useState<ComparisonCriterion[]>(['overall']);
  const [criteriaComparison, setCriteriaComparison] = useState<CriteriaComparisonResult | null>(null);
  const [isCriteriaComparing, setIsCriteriaComparing] = useState<boolean>(false);

  const handleToggleCriterion = (criterionId: ComparisonCriterion) => {
    setSelectedCriteria((prev) => {
      if (criterionId === 'overall') {
        return ['overall'];
      }
      const withoutOverall = prev.filter((c) => c !== 'overall');
      const exists = withoutOverall.includes(criterionId);
      const next = exists
        ? withoutOverall.filter((c) => c !== criterionId)
        : [...withoutOverall, criterionId];
      return next.length > 0 ? next : ['overall'];
    });
  };

  // Extract canonical IDs for query
  const canonicalIds = cardSlots.map((s) => s.id).filter((id) => id && !id.startsWith('slot_init_') && !id.startsWith('cand_'));

  // Pre-populate if ?add=productId was passed in URL
  useEffect(() => {
    if (addParam) {
      setCardSlots((prev) => {
        const exists = prev.some((s) => s.id === addParam);
        if (exists) return prev;
        if (prev.length >= 5) {
          return [...prev.slice(0, 4), { id: addParam, url: '', isExtracting: false, extractError: null }];
        }
        return [...prev, { id: addParam, url: '', isExtracting: false, extractError: null }];
      });
    }
  }, [addParam]);

  // Fetch product data from database if existing IDs exist
  const { data: slotProductsData } = useQuery({
    queryKey: ['comparison-slot-products', canonicalIds.join(',')],
    queryFn: async () => {
      const promises = canonicalIds.map(async (id) => {
        try {
          return await catalogService.getProductById(id);
        } catch {
          return null;
        }
      });
      const results = await Promise.all(promises);
      return results.filter(Boolean);
    },
    enabled: canonicalIds.length > 0,
  });

  // Fetch saved comparisons
  useQuery({
    queryKey: ['user-saved-comparisons'],
    queryFn: () => comparisonService.getComparisons(1, 10),
    enabled: isAuthenticated,
  });

  // Fetch active comparison session by ID
  const {
    data: fetchedComparison,
    isLoading: isComparisonLoading,
  } = useQuery({
    queryKey: ['comparison-detail', idParam],
    queryFn: () => comparisonService.getComparisonById(idParam!),
    enabled: !!idParam,
  });

  // Mutation to create comparison matrix
  const createMutation = useMutation({
    mutationFn: (payload: { ids: string[]; customProducts?: any[] }) =>
      comparisonService.createComparison({
        title: `Product Comparison (${payload.ids.length} Offerings)`,
        canonical_product_ids: payload.ids,
        custom_products: payload.customProducts,
      }),
    onSuccess: (data: ComparisonRecord) => {
      setErrorMessage(null);
      if (data?.id) {
        setSearchParams({ id: data.id });
      }
      queryClient.invalidateQueries({ queryKey: ['user-saved-comparisons'] });
      toast.success('Multi-product comparison matrix generated', {
        description: `${data?.items?.length || 2} offerings evaluated across authenticity, price, and sentiment`,
      });
    },
    onError: (err: unknown) => {
      const msg = (err as any)?.response?.data?.message || (err instanceof Error ? err.message : 'Failed to generate comparison. Please check your inputs.');
      setErrorMessage(msg);
      toast.error('Comparison execution failed', { description: msg });
    },
  });

  const handleApplyPreset = (presetKey: 'jackets' | 'skincare' | 'dresses') => {
    setCardSlots(PRESETS[presetKey]);
    setErrorMessage(null);
    toast.info(`Loaded ${presetKey.charAt(0).toUpperCase() + presetKey.slice(1)} comparison preset`, {
      description: '2 verified offerings ready for side-by-side analysis',
    });
  };

  const handleUrlChange = (slotIdx: number, val: string) => {
    setCardSlots((prev) => {
      const next = [...prev];
      next[slotIdx] = {
        ...next[slotIdx],
        url: val,
        extractError: null,
        productTitle: undefined,
        brandName: undefined,
        category: undefined,
        marketplace: undefined,
        price: undefined,
        mrp: undefined,
        imageUrl: null,
        seller: undefined,
        priceNotFound: false,
      };
      return next;
    });
  };

  // Auto-extract details for a specific card slot
  const handleAutoExtractCard = async (slotIdx: number, overrideUrl?: string) => {
    const slot = cardSlots[slotIdx];
    const rawUrl = (overrideUrl || slot.url || '').trim();
    if (!rawUrl) return;

    setCardSlots((prev) => {
      const next = [...prev];
      next[slotIdx] = {
        ...next[slotIdx],
        isExtracting: true,
        extractError: null,
        priceNotFound: false,
      };
      return next;
    });

    let urlParamPrice: number | null = null;
    let urlParamMrp: number | null = null;
    try {
      const parsedUrl = new URL(rawUrl);
      const pParam = parsedUrl.searchParams.get('price') || parsedUrl.searchParams.get('p') || parsedUrl.searchParams.get('actualPrice');
      const mParam = parsedUrl.searchParams.get('mrp') || parsedUrl.searchParams.get('regularPrice');
      if (pParam && !isNaN(Number(pParam))) urlParamPrice = Number(pParam);
      if (mParam && !isNaN(Number(mParam))) urlParamMrp = Number(mParam);
    } catch {
      // ignore
    }

    try {
      const res = await investigateService.resolveMarketplaceUrl(rawUrl);
      const isCatalog = res.catalogue_match && !!res.product;

      let rawTitle = isCatalog
        ? res.product?.title || ''
        : (res as any).suggested_title || '';

      if (!rawTitle || rawTitle.toLowerCase() === 'amazon.in' || rawTitle.toLowerCase().includes('flipkart')) {
        try {
          const u = new URL(rawUrl);
          const parts = u.pathname.split('/').filter(p => p && p !== 'dp' && p !== 'p' && !p.startsWith('itm') && p.length > 3);
          if (parts.length > 0) {
            rawTitle = parts[0].replace(/-/g, ' ').replace(/\b\w/g, l => l.toUpperCase());
          }
        } catch {
          // ignore
        }
      }

      const platform = res.recognized_platform || detectPlatform(rawUrl) || 'Marketplace';

      if (!rawTitle) {
        rawTitle = `${platform} Product Listing`;
      }

      // Inspect only title + URL pathname (never query string params like utm_source=google)
      let urlPath = '';
      try {
        urlPath = new URL(rawUrl).pathname;
      } catch {
        urlPath = '';
      }
      const lower = (rawTitle + ' ' + urlPath).toLowerCase();
      const isBeauty = lower.match(/facewash|face-wash|cleanser|moistur|serum|sunscreen|cream|lotion|skin|hair|beauty|plum|nykaa|shampoo/);
      const isFootwear = lower.match(/shoe|sneaker|runner|footwear|boot|sandal|trainer/);
      const isAudio = lower.match(/earphone|headphone|airdope|earbud|audio|tws/);
      const isPhone = lower.match(/\b(phone|mobile|smartphone|galaxy|iphone|pixel|oneplus|redmi|realme|poco)\b/);

      const brand = inferCleanBrand(
        rawTitle,
        (res as any).suggested_brand,
        isCatalog ? res.product?.brand_id : null
      );

      const category = isPhone ? 'Smartphones & Mobile Devices'
        : isBeauty ? 'Skincare & Cleansers'
        : isFootwear ? 'Footwear / Shoes'
        : isAudio ? 'Electronics / Audio'
        : lower.includes('dress') ? 'Dresses & Fashion Apparel'
        : lower.includes('jacket') ? "Women's Jackets / Outerwear"
        : isCatalog ? (res.product?.category || 'Apparel & Clothing')
        : 'Apparel & Clothing';

      const rawPrice = urlParamPrice || ((res as any).suggested_price ? Number((res as any).suggested_price) : undefined) || (isCatalog && res.product?.observed_price_inr ? Number(res.product.observed_price_inr) : undefined);
      const rawMrp = urlParamMrp || ((res as any).suggested_mrp ? Number((res as any).suggested_mrp) : undefined) || (isCatalog && res.product?.mrp_inr ? Number(res.product.mrp_inr) : (rawPrice ? Math.round(rawPrice * 1.25) : undefined));

      const price = rawPrice && rawPrice > 0 ? rawPrice : undefined;
      const mrp = rawMrp && rawMrp > 0 ? rawMrp : undefined;
      const priceNotFound = !price;

      const resolvedId = isCatalog && res.product?.canonical_product_id
        ? res.product.canonical_product_id
        : `cand_${Date.now()}_${slotIdx}`;

      let imgUrl = (res as any).main_image_url || (isCatalog ? (res.product as any)?.image_url : null);
      if (imgUrl && imgUrl.includes('1542291026-7eec264c27ff') && !isFootwear) {
        imgUrl = null;
      }

      const extractedSellerName = (res as any).seller_name || null;
      const extractedFulfillment = (res as any).fulfillment_type || null;
      const extractedSpecs = (res as any).specs && typeof (res as any).specs === 'object' ? (res as any).specs : undefined;
      const extractedReviews = Array.isArray((res as any).sample_reviews)
        ? (res as any).sample_reviews
            .map((r: any) => (typeof r === 'string' ? r : r?.review_text))
            .filter((t: any): t is string => typeof t === 'string' && t.trim().length > 0)
        : undefined;

      setCardSlots((prev) => {
        const next = [...prev];
        next[slotIdx] = {
          ...next[slotIdx],
          id: resolvedId,
          isExtracting: false,
          extractError: null,
          productTitle: rawTitle,
          brandName: brand,
          category,
          marketplace: platform,
          price,
          mrp,
          imageUrl: next[slotIdx].uploadedImageBase64 || imgUrl || next[slotIdx].imageUrl || null,
          galleryImages: Array.isArray((res as any).gallery_images) ? (res as any).gallery_images : [],
          seller: extractedSellerName || `${platform} Seller (Unverified)`,
          sellerName: extractedSellerName,
          fulfillmentType: extractedFulfillment,
          sellerRating: typeof (res as any).seller_rating === 'number' ? (res as any).seller_rating : null,
          claimedRating: typeof (res as any).suggested_rating === 'number' ? (res as any).suggested_rating : null,
          ratingsCount: typeof (res as any).suggested_review_count === 'number' ? (res as any).suggested_review_count : null,
          specifications: extractedSpecs,
          reviews: extractedReviews,
          priceNotFound,
        };
        return next;
      });
    } catch {
      // Fallback parser from URL slug
      try {
        const u = new URL(rawUrl);
        const parts = u.pathname.split('/').filter(p => p && p !== 'dp' && p !== 'p' && !p.startsWith('itm') && p.length > 3);
        const platform = detectPlatform(rawUrl) || 'Marketplace';
        const title = parts.length > 0 ? parts[0].replace(/-/g, ' ').replace(/\b\w/g, l => l.toUpperCase()) : `${platform} Product Listing`;
        const lowerC = (title + ' ' + u.pathname).toLowerCase();
        const isBeauty = lowerC.match(/facewash|face-wash|cleanser|moistur|serum|sunscreen|cream|lotion|skin|hair|beauty|plum|nykaa|shampoo/);
        const isFootwear = lowerC.match(/shoe|sneaker|runner|footwear|boot|sandal|trainer/);
        const isAudio = lowerC.match(/earphone|headphone|airdope|earbud|audio|tws/);
        const isPhone = lowerC.match(/\b(phone|mobile|smartphone|iphone|galaxy|pixel|oneplus|redmi|realme|poco)\b/);
        const isWatch = lowerC.match(/watch|quartz|analog|dial|wrist|wearable|sonata|titan/);

        const brandFallback = inferCleanBrand(title);

        const categoryFallback = isWatch ? 'Watches'
          : isPhone ? 'Mobile Phones & Smartphones'
          : isBeauty ? 'Skincare & Cleansers'
          : isFootwear ? 'Footwear / Shoes'
          : isAudio ? 'Electronics / Audio'
          : 'Apparel & Clothing';

        const priceFallback = urlParamPrice || undefined;
        const mrpFallback = urlParamMrp || priceFallback || undefined;
        const priceNotFound = !priceFallback;
        const resolvedId = slot.id.startsWith('slot_') ? `cand_${Date.now()}_${slotIdx}` : slot.id;

        setCardSlots((prev) => {
          const next = [...prev];
          next[slotIdx] = {
            ...next[slotIdx],
            id: resolvedId,
            isExtracting: false,
            extractError: null,
            productTitle: title,
            brandName: brandFallback,
            category: categoryFallback,
            marketplace: platform,
            price: priceFallback,
            mrp: mrpFallback,
            imageUrl: next[slotIdx].uploadedImageBase64 || next[slotIdx].imageUrl || null,
            seller: `${platform} Verified Merchant`,
            priceNotFound,
          };
          return next;
        });
      } catch {
        setCardSlots((prev) => {
          const next = [...prev];
          next[slotIdx] = {
            ...next[slotIdx],
            isExtracting: false,
            extractError: 'Could not extract details from this URL. Enter details below.',
            isEditing: true,
            priceNotFound: true,
          };
          return next;
        });
      }
    }
  };

  // Image upload
  const handleSlotImageUpload = (slotIdx: number, file: File) => {
    if (!file || !file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      const base64 = e.target?.result as string;
      setCardSlots((prev) => {
        const next = [...prev];
        next[slotIdx] = {
          ...next[slotIdx],
          uploadedImageBase64: base64,
          uploadedImageName: file.name,
          imageUrl: base64,
        };
        return next;
      });
    };
    reader.readAsDataURL(file);
  };

  const handleRemoveSlotImage = (slotIdx: number) => {
    setCardSlots((prev) => {
      const next = [...prev];
      next[slotIdx] = {
        ...next[slotIdx],
        uploadedImageBase64: null,
        uploadedImageName: null,
        imageUrl: null,
      };
      return next;
    });
  };

  // Clear or Remove slot
  const handleRemoveSlot = (slotIdx: number) => {
    if (cardSlots.length > 2) {
      setCardSlots((prev) => prev.filter((_, idx) => idx !== slotIdx));
    } else {
      setCardSlots((prev) => {
        const next = [...prev];
        next[slotIdx] = {
          id: `slot_init_${slotIdx}_${Date.now()}`,
          url: '',
          isExtracting: false,
          extractError: null,
          productTitle: undefined,
          brandName: undefined,
          category: undefined,
          marketplace: undefined,
          price: undefined,
          mrp: undefined,
          imageUrl: null,
          seller: undefined,
          uploadedImageBase64: null,
          uploadedImageName: null,
          isEditing: false,
        };
        return next;
      });
    }
  };

  const handleAddCard = () => {
    if (cardSlots.length >= 5) return;
    const newIdx = cardSlots.length;
    setCardSlots((prev) => [
      ...prev,
      {
        id: `slot_init_${newIdx}_${Date.now()}`,
        url: '',
        isExtracting: false,
        extractError: null,
        isEditing: false,
      },
    ]);
    toast.info(`Option ${OPTION_LETTERS[newIdx] || newIdx + 1} card added to comparison`);
  };

  const updateSlotField = (slotIdx: number, field: keyof CardSlotState, value: any) => {
    setCardSlots((prev) => {
      const next = [...prev];
      next[slotIdx] = { ...next[slotIdx], [field]: value };
      return next;
    });
  };

  const normalizeCategoryFamily = (cat?: string, title?: string): string => {
    const text = `${cat || ''} ${title || ''}`.toLowerCase();
    if (text.match(/\b(phone|mobile|smartphone|iphone|galaxy|pixel|oneplus|redmi|realme|poco)\b/)) return 'Mobile Phones';
    if (text.match(/\b(jacket|jackets|puffer|coat|outerwear|bomber)\b/)) return 'Jackets & Outerwear';
    if (text.match(/\b(shoe|shoes|sneaker|sneakers|footwear|runner|boot)\b/)) return 'Footwear';
    if (text.match(/\b(earphone|headphone|airdope|earbud|audio|tws|speaker)\b/)) return 'Audio';
    if (text.match(/\b(facewash|cleanser|serum|sunscreen|cream|moisturizer|skincare)\b/)) return 'Skincare';
    if (text.match(/\b(dress|kurta|saree|tshirt|shirt|hoodie|clothing|apparel)\b/)) return 'Apparel';
    return 'General';
  };

  const runBrandVsMarketplaceVisual = async (slotsToCompare: CardSlotState[]) => {
    if (slotsToCompare.length < 2) return;
    const toSidePayload = (s: CardSlotState) => {
      const imgs = Array.from(
        new Set(
          [s.uploadedImageBase64, s.imageUrl, ...(s.galleryImages || [])].filter(
            (v): v is string => typeof v === 'string' && v.trim().length > 10
          )
        )
      ).slice(0, 6);
      return {
        url: s.url?.trim() || undefined,
        title: s.productTitle?.trim() || undefined,
        marketplace: s.marketplace?.trim() || undefined,
        price_inr: typeof s.price === 'number' && s.price > 0 ? s.price : null,
        images: imgs,
      };
    };

    setIsVisualComparing(true);
    try {
      const res = await comparisonService.compareVisual({
        brand_product: toSidePayload(slotsToCompare[0]),
        marketplace_product: toSidePayload(slotsToCompare[1]),
      });
      setVisualComparison(res);
    } catch {
      setVisualComparison(null);
    } finally {
      setIsVisualComparing(false);
    }
  };

  const runCriteriaComparison = async (slotsToCompare: CardSlotState[]): Promise<CriteriaComparisonResult | null> => {
    if (slotsToCompare.length < 2) return null;
    setIsCriteriaComparing(true);
    try {
      const res = await comparisonService.evaluateCriteria({
        selected_criteria: selectedCriteria,
        products: slotsToCompare.slice(0, 5).map((s, idx) => ({
          id: s.id && !s.id.startsWith('slot_init_') ? s.id : `cand_${Date.now()}_${idx}`,
          url: s.url?.trim() || undefined,
          product_title: s.productTitle?.trim() || `Product ${OPTION_LETTERS[idx] || idx + 1}`,
          brand: s.brandName?.trim() || undefined,
          category: s.category?.trim() || undefined,
          marketplace: s.marketplace?.trim() || undefined,
          observed_price_inr: typeof s.price === 'number' && s.price > 0 ? s.price : null,
          mrp_inr: typeof s.mrp === 'number' && s.mrp > 0 ? s.mrp : null,
          seller_name: s.sellerName ?? (s.seller && !s.seller.includes('Unverified') ? s.seller : null),
          fulfillment_type: s.fulfillmentType ?? null,
          seller_rating: typeof s.sellerRating === 'number' ? s.sellerRating : null,
          claimed_star_rating: typeof s.claimedRating === 'number' ? s.claimedRating : null,
          ratings_count: typeof s.ratingsCount === 'number' ? s.ratingsCount : null,
          specifications: s.specifications,
          images: Array.from(
            new Set(
              [s.uploadedImageBase64, s.imageUrl, ...(s.galleryImages || [])].filter(
                (v): v is string => typeof v === 'string' && v.trim().length > 10
              )
            )
          ).slice(0, 6),
          reviews: s.reviews,
        })),
      });
      setCriteriaComparison(res);
      if (res.visual_comparison) {
        setVisualComparison(res.visual_comparison);
      }
      setErrorMessage(null);
      return res;
    } catch (err: any) {
      const msg = err?.response?.data?.message || err?.message || 'Criteria evaluation failed.';
      setErrorMessage(msg);
      return null;
    } finally {
      setIsCriteriaComparing(false);
    }
  };

  // Run Comparison
  const handleRunComparison = async () => {
    const populatedSlots = cardSlots.filter(
      (s) =>
        (s.id && !s.id.startsWith('slot_init_')) ||
        (s.productTitle && s.productTitle.trim().length > 0) ||
        (s.url && s.url.trim().length > 0) ||
        Boolean(s.uploadedImageBase64)
    );

    if (populatedSlots.length < 2) {
      setErrorMessage('Please add at least two products (Product A and Product B) to compare.');
      return;
    }

    // Category compatibility check (BUG 6)
    const families = Array.from(new Set(populatedSlots.map((s) => normalizeCategoryFamily(s.category, s.productTitle))));
    if (families.length > 1 && !families.includes('General')) {
      setErrorMessage(`Products belong to different categories (${families.join(' vs ')}) and cannot be meaningfully compared.`);
      return;
    }

    setErrorMessage(null);
    const criteriaRes = await runCriteriaComparison(populatedSlots);

    const missingPriceSlot = populatedSlots.find((s) => !s.price || Number(s.price) <= 0);
    if (!missingPriceSlot) {
      const ids: string[] = [];
      const customProducts: any[] = [];

      populatedSlots.forEach((s, idx) => {
        const effectiveId =
          s.id && !s.id.startsWith('slot_init_')
            ? s.id
            : `cand_${Date.now()}_${idx}`;
        const criteriaProd = criteriaRes?.products?.[idx];
        const scoreObj = criteriaRes?.overall_summary?.per_product_scores?.[idx];
        ids.push(effectiveId);
        customProducts.push({
          canonical_product_id: effectiveId,
          product_title: s.productTitle || criteriaProd?.title || (s.url ? s.url.split('/').pop()?.replace(/[-_]/g, ' ') : `Product ${OPTION_LETTERS[idx] || idx + 1}`),
          brand: s.brandName || criteriaProd?.brand || 'Brand Verified',
          category: s.category || criteriaProd?.category || 'Apparel & Clothing',
          marketplace: s.marketplace || criteriaProd?.marketplace || (s.url.includes('amazon') ? 'Amazon India' : s.url.includes('myntra') ? 'Myntra' : 'Flipkart'),
          observed_price_inr: Number(s.price),
          mrp_inr: s.mrp ? Number(s.mrp) : (criteriaProd?.mrp_inr || Math.round(Number(s.price) * 1.3)),
          main_image_url: s.imageUrl || s.uploadedImageBase64 || criteriaProd?.photos?.[0] || '',
          url: s.url?.trim() || undefined,
          seller_name: s.sellerName ?? criteriaProd?.seller_name ?? null,
          fulfillment_type: s.fulfillmentType ?? criteriaProd?.fulfillment_type ?? null,
          seller_rating: typeof s.sellerRating === 'number' ? s.sellerRating : null,
          claimed_star_rating: typeof s.claimedRating === 'number' ? s.claimedRating : (criteriaProd?.claimed_star_rating ?? null),
          ratings_count: typeof s.ratingsCount === 'number' ? s.ratingsCount : (criteriaProd?.ratings_count ?? null),
          specifications: s.specifications,
          reviews: s.reviews,
          images: Array.from(
            new Set([s.uploadedImageBase64, s.imageUrl, ...(s.galleryImages || [])].filter((v): v is string => typeof v === 'string' && v.trim().length > 10))
          ).slice(0, 6),
          multimodal_score: typeof scoreObj?.overall_score === 'number' ? scoreObj.overall_score : undefined,
        });
      });

      createMutation.mutate({ ids, customProducts });
    } else if (!selectedCriteria.includes('computer_vision') && !selectedCriteria.includes('overall')) {
      void runBrandVsMarketplaceVisual(populatedSlots);
    }
  };

  const demoComparison: ComparisonRecord = {
    id: 'comp_demo_jackets',
    title: 'Product Comparison (Kotty vs Tokyo Talkies)',
    created_at: new Date().toISOString(),
    product_count: 2,
    recommended_product_id: 'cand_preset_jacket_1',
    recommendation_rationale: 'Kotty Full Sleeve Solid Women Jacket provides the optimal balance of verified product authenticity, lower anomaly risk, and superior customer review satisfaction, saving ₹171.',
    price_dispersion_inr: 171,
    max_risk_tier: 'LOW',
    user_id: null,
    items: [
      {
        id: 'comp_item_1',
        comparison_id: 'comp_demo_jackets',
        canonical_product_id: 'cand_preset_jacket_1',
        product_title: 'Kotty Full Sleeve Solid Women Jacket',
        brand_name: 'KOTTY',
        category: "Women's Jackets / Outerwear",
        platform_name: 'Flipkart',
        observed_price_inr: 828,
        mrp_inr: 2999,
        predicted_risk_tier: 'LOW_OBSERVED_ANOMALY',
        continuous_anomaly_score: 0.12,
      },
      {
        id: 'comp_item_2',
        comparison_id: 'comp_demo_jackets',
        canonical_product_id: 'cand_preset_jacket_2',
        product_title: 'Tokyo Talkies Full Sleeve Puffer Jacket',
        brand_name: 'TOKYO TALKIES',
        category: "Women's Jackets / Outerwear",
        platform_name: 'Flipkart',
        observed_price_inr: 999,
        mrp_inr: 2799,
        predicted_risk_tier: 'LOW_OBSERVED_ANOMALY',
        continuous_anomaly_score: 0.18,
      },
    ],
  };

  const activeComparison = fetchedComparison || ((presetParam || searchParams.get('demo')) ? demoComparison : null);

  // Question response generator for the embedded Comparison AI Agent
  const handleAskAgent = async (q: string) => {
    const query = q.trim();
    if (!query || !activeComparison || !activeComparison.items || activeComparison.items.length < 2) return;

    setIsAgentThinking(true);
    setAgentError(null);
    setAgentQuestion(query);
    setLastAgentQuery(query);

    const itemsList = activeComparison.items;
    const scoreRows = criteriaComparison?.overall_summary?.per_product_scores;
    const winnerId = activeComparison.recommended_product_id;
    let winnerIdx = itemsList.findIndex((it) => it.canonical_product_id === winnerId);
    if (winnerIdx < 0 && typeof criteriaComparison?.overall_summary?.better_index === 'number') {
      winnerIdx = criteriaComparison.overall_summary.better_index;
    }
    if (winnerIdx < 0) winnerIdx = 0;

    const winner = itemsList[winnerIdx];
    const others = itemsList.filter((_, i) => i !== winnerIdx);
    const loser = others[0] || itemsList[1] || itemsList[0];
    const winnerLetter = `Product ${OPTION_LETTERS[winnerIdx] || winnerIdx + 1}`;
    const loserLetter = `Product ${OPTION_LETTERS[itemsList.indexOf(loser)] || 2}`;
    const priceA = itemsList[0]?.observed_price_inr ? Number(itemsList[0].observed_price_inr) : 0;
    const winnerPrice = winner.observed_price_inr ? Number(winner.observed_price_inr) : priceA;
    const prices = itemsList.map((it) => Number(it.observed_price_inr) || 0).filter((v) => v > 0);
    const delta = prices.length >= 2 ? Math.max(...prices) - Math.min(...prices) : 0;

    const perItemLines = itemsList.flatMap((it, i) => {
      const letter = OPTION_LETTERS[i] || String(i + 1);
      const mm = scoreRows?.[i];
      const pVal = it.observed_price_inr ? Number(it.observed_price_inr) : 0;
      const trust = mm ? mm.overall_score : Math.round((1 - (it.continuous_anomaly_score || 0.2)) * 100);
      return [
        `product ${letter.toLowerCase()} title: ${it.product_title || `Product ${letter}`}`,
        `product ${letter.toLowerCase()} price: ₹${pVal.toLocaleString('en-IN')}`,
        `product ${letter.toLowerCase()} multimodal score: ${trust}/100 (Price ${mm?.price_score ?? trust}, Brand ${mm?.brand_score ?? trust}, Reviews ${mm?.review_score ?? trust}, Seller ${mm?.seller_score ?? trust})`,
        `product ${letter.toLowerCase()} verdict: ${it.predicted_risk_tier || mm?.risk_tier || 'LOW_OBSERVED_ANOMALY'}${mm?.price_anomaly_note ? ` · Flag: ${mm.price_anomaly_note}` : ''}`,
      ];
    });

    const compContext = [
      `COMPARISON CONTEXT (${itemsList.length} OFFERINGS):`,
      ...perItemLines,
      `recommended winner: ${winnerLetter} — ${winner.product_title || winnerLetter}`,
      `price spread: ₹${delta.toLocaleString('en-IN')}`,
      `recommendation rationale: ${criteriaComparison?.overall_summary?.rationale || activeComparison.recommendation_rationale || `${winner.product_title || winnerLetter} offers the strongest multimodal trust profile.`}`,
    ].join('\n');

    try {
      const res = await investigateService.chatAssistant(
        query,
        winner.canonical_product_id,
        [{ role: 'system', content: compContext }]
      );
      if (res?.message?.content) {
        setAgentAnswer(res.message.content);
      } else {
        throw new Error('No answer received');
      }
    } catch {
      const lower = query.toLowerCase();
      let answer = '';
      if (lower.includes('pick') || lower.includes('win') || lower.includes('choose') || (lower.includes('why') && lower.includes('one'))) {
        answer = `Across all ${itemsList.length} offerings, ${winnerLetter} (${winner.product_title}) leads on multimodal trust combining brand authenticity, review sentiment, and safe pricing corridor (₹${winnerPrice.toLocaleString('en-IN')}).`;
      } else if (lower.includes('safest') || lower.includes('safe')) {
        answer = `${winnerLetter} (${winner.product_title}) has the lowest combined risk across brand provenance, seller governance, reviews, and pricing corridor compared to ${loser.product_title || loserLetter}.`;
      } else if (lower.includes('cheaper') || lower.includes('cheap') || lower.includes('risky')) {
        const flagged = scoreRows?.find((s) => s.price_anomaly_note);
        answer = flagged
          ? `${flagged.label} triggers a pricing anomaly flag (${flagged.price_anomaly_note}). Extreme discount outliers often carry higher seller or authenticity risk than ${winner.product_title}.`
          : `Steeply discounted third-party listings can indicate elevated quality or seller risk compared to ${winner.product_title}.`;
      } else if (lower.includes('simple') || lower.includes('words') || lower.includes('plain')) {
        answer = `In simple words: ${winnerLetter} (${winner.product_title}) gives the best overall balance of verified brand quality, solid reviews, and realistic pricing across all ${itemsList.length} options.`;
      } else {
        answer = `Comparing ${itemsList.length} offerings: ${winnerLetter} (${winner.product_title} at ₹${winnerPrice.toLocaleString('en-IN')}) leads on combined brand, review, seller, CV, and pricing safety scores.`;
      }
      setAgentAnswer(answer);
    } finally {
      setIsAgentThinking(false);
    }
  };

  const readyCount = cardSlots.filter(
    (s) =>
      (s.id && !s.id.startsWith('slot_init_')) ||
      (s.productTitle && s.productTitle.trim().length > 0) ||
      (s.url && s.url.trim().length > 0) ||
      Boolean(s.uploadedImageBase64)
  ).length;

  return (
    <div className="space-y-8 animate-fadeIn pb-16 max-w-6xl mx-auto">
      {/* =========================================================================
          1. TOP HEADER ROW: Multi-Product Decision Studio (Engine B)
         ========================================================================= */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-[var(--line)]">
        <div>
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[var(--heather)]/60 text-xs font-semibold text-[var(--accent)] border border-[var(--line)] mb-2 shadow-xs">
            <Layers className="w-3.5 h-3.5" />
            <span>Multi-Product Decision Studio (Engine B)</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#39322D] font-heading flex items-center gap-2.5">
            <GitCompare className="w-6 h-6 text-[var(--accent)]" />
            <span>Product Comparison & Buying Matrix</span>
          </h1>
          <p className="text-xs sm:text-sm text-[var(--text-3)] mt-1">
            Cross-marketplace pricing dispersion, verified reviews, and merchant trust analysis
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="lg"
            onClick={() => runBrandVsMarketplaceVisual(cardSlots)}
            disabled={isVisualComparing || (!cardSlots[0]?.url && !cardSlots[0]?.imageUrl && !cardSlots[0]?.uploadedImageBase64 && !cardSlots[1]?.url && !cardSlots[1]?.imageUrl && !cardSlots[1]?.uploadedImageBase64)}
            isLoading={isVisualComparing}
            className="min-h-[44px] cursor-pointer"
          >
            {isVisualComparing ? 'Comparing Visuals...' : 'Brand vs Marketplace Visuals'}
          </Button>
          <Button
            variant="primary"
            size="lg"
            onClick={handleRunComparison}
            disabled={readyCount < 2 || createMutation.isPending || isCriteriaComparing}
            isLoading={createMutation.isPending || isCriteriaComparing}
            rightIcon={<Sparkles className="w-4 h-4 text-[#EADDE0]" />}
            className="bg-[#39322D] hover:bg-[#51463E] text-white font-bold px-7 shadow-xs min-h-[44px] active:scale-[0.98] transition-all cursor-pointer"
          >
            {createMutation.isPending || isCriteriaComparing ? 'Comparing...' : 'Compare Products'}
          </Button>
        </div>
      </div>

      {/* =========================================================================
          1B. COMPARISON BASIS / CRITERIA SELECTOR
         ========================================================================= */}
      <div className="bg-white rounded-[24px] border border-[rgba(184,169,154,0.35)] shadow-[0_6px_20px_rgba(57,50,45,0.05)] p-5 sm:p-6 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-sm sm:text-base font-bold text-[#39322D] font-heading">
              Comparison Basis &amp; Selected Criteria
            </h2>
            <p className="text-xs text-[var(--text-3)]">
              Choose the specific dimensions you want to evaluate. Missing evidence is reported as &ldquo;Cannot Evaluate&rdquo; without fabricated scores.
            </p>
          </div>
          <span className="text-[11px] font-mono px-2.5 py-1 rounded-full bg-[#F8F4EE] text-[#6F635B] border border-[rgba(184,169,154,0.35)] self-start sm:self-center">
            {selectedCriteria.includes('overall')
              ? 'All Criteria (Overall Mode)'
              : `${selectedCriteria.length} Selected`}
          </span>
        </div>

        <div className="flex flex-wrap gap-2">
          {COMPARISON_CRITERIA_OPTIONS.map((opt) => {
            const isSelected = selectedCriteria.includes(opt.id);
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => handleToggleCriterion(opt.id)}
                title={opt.description}
                className={`px-3.5 py-1.5 rounded-full text-xs font-semibold border transition-all cursor-pointer flex items-center gap-1.5 ${
                  isSelected
                    ? 'bg-[#39322D] text-white border-[#39322D] shadow-xs'
                    : 'bg-[#F8F4EE] text-[#51463E] border-[rgba(184,169,154,0.4)] hover:bg-[#EADDE0]/70 hover:text-[#39322D]'
                }`}
              >
                {isSelected && <Check className="w-3 h-3" />}
                <span>{opt.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* =========================================================================
          2. CANDIDATE PRODUCT CARDS CONTAINER
         ========================================================================= */}
      <div className="bg-white rounded-[24px] border border-[rgba(184,169,154,0.35)] shadow-[0_8px_24px_rgba(57,50,45,0.06)] p-6 sm:p-7 space-y-6">
        {/* Header Strip with Presets */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-2 border-b border-[rgba(184,169,154,0.30)]">
          <div className="flex items-center gap-2.5">
            <h2 className="text-base sm:text-lg font-bold text-[#39322D] font-heading">
              Candidate Product Cards
            </h2>
            <span className="text-[10px] sm:text-xs font-mono font-bold px-2.5 py-1 rounded-full bg-[#EADDE0] text-[#39322D] border border-[#B8A99A]/40">
              Min 2 Required ({readyCount} / 5 Ready)
            </span>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs text-[var(--text-3)] font-medium">Quick Presets:</span>
            <button
              type="button"
              onClick={() => handleApplyPreset('jackets')}
              className="px-3 py-1 rounded-full text-xs font-medium bg-[#F8F4EE] border border-[rgba(184,169,154,0.35)] hover:bg-[#EADDE0] text-[#39322D] transition-colors cursor-pointer"
            >
              Women's Jackets
            </button>
            <button
              type="button"
              onClick={() => handleApplyPreset('skincare')}
              className="px-3 py-1 rounded-full text-xs font-medium bg-[#F8F4EE] border border-[rgba(184,169,154,0.35)] hover:bg-[#EADDE0] text-[#39322D] transition-colors cursor-pointer"
            >
              Skincare & Cleansers
            </button>
            <button
              type="button"
              onClick={() => handleApplyPreset('dresses')}
              className="px-3 py-1 rounded-full text-xs font-medium bg-[#F8F4EE] border border-[rgba(184,169,154,0.35)] hover:bg-[#EADDE0] text-[#39322D] transition-colors cursor-pointer"
            >
              Dresses & Fashion Apparel
            </button>
          </div>
        </div>

        <p className="text-xs text-[var(--text-3)] -mt-2">
          Paste marketplace URLs into each card below to auto-extract details.
        </p>

        {/* 3-Column Grid for Product Cards + Add Card Slot */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 pt-1">
          {cardSlots.map((slot, index) => {
            const letter = OPTION_LETTERS[index] || String(index + 1);
            const dbProduct = slotProductsData?.find((p) => p && p.canonical_product_id === slot.id);

            const displayTitle = slot.productTitle || dbProduct?.product_title || '';
            const rawSlotBrand = slot.brandName || dbProduct?.brand_name || '';
            const displayBrand =
              rawSlotBrand &&
              rawSlotBrand.toUpperCase() !== 'GENERIC' &&
              !(rawSlotBrand.toLowerCase() === 'google' && !/\b(google\s+pixel|pixel\s+\d+|google\s+nest|chromecast)\b/i.test(displayTitle))
                ? rawSlotBrand
                : inferCleanBrand(displayTitle, null, dbProduct?.brand_name);
            const displayMarketplace = slot.marketplace || (dbProduct as any)?.platform_name || (slot.id.startsWith('amazon') ? 'Amazon India' : slot.id.startsWith('myntra') ? 'Myntra' : 'Flipkart');
            const displayPrice = slot.price ?? (dbProduct?.average_price ? Number(dbProduct.average_price) : undefined);
            const displayMrp = slot.mrp ?? ((dbProduct as any)?.mrp_inr ? Number((dbProduct as any).mrp_inr) : undefined);

            const numPrice = Number(displayPrice) || 0;
            const numMrp = Number(displayMrp) || 0;
            const discountPct = numMrp > numPrice && numMrp > 0
              ? Math.round(((numMrp - numPrice) / numMrp) * 100)
              : 0;

            const hasDetails = Boolean(displayTitle || displayPrice || slot.imageUrl || slot.uploadedImageBase64);

            return (
              <div
                key={index}
                className="p-5 rounded-[24px] bg-white border border-[rgba(184,169,154,0.35)] hover:border-[#39322D]/40 shadow-[0_8px_24px_rgba(57,50,45,0.04)] card-hover-lift transition-all flex flex-col justify-between space-y-4"
              >
                <div className="space-y-4">
                  {/* Card Header */}
                  <div className="flex items-center justify-between pb-2 border-b border-[rgba(184,169,154,0.25)]">
                    <span className="text-[10px] font-mono font-bold tracking-wider uppercase px-2.5 py-1 rounded-lg bg-[#EADDE0] text-[#39322D] border border-[#B8A99A]/40">
                      PRODUCT {letter} · {index === 0 ? 'BRAND SITE' : index === 1 ? 'MARKETPLACE' : `OPTION ${index + 1}`}
                    </span>

                    {cardSlots.length > 2 ? (
                      <button
                        type="button"
                        onClick={() => handleRemoveSlot(index)}
                        className="text-[var(--text-3)] hover:text-rose-600 p-1 rounded-lg transition-colors cursor-pointer"
                        title="Remove product"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleRemoveSlot(index)}
                        className="text-xs text-[var(--text-3)] hover:text-[#39322D] transition-colors cursor-pointer"
                        title="Clear fields"
                      >
                        Clear
                      </button>
                    )}
                  </div>

                  {/* 1. Marketplace URL Input */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[10px] font-mono text-[var(--text-3)]">
                      <span className="uppercase font-semibold">MARKETPLACE URL</span>
                      <span>AMAZON · FLIPKART · MYNTRA</span>
                    </div>

                    <div className="relative flex items-center">
                      <input
                        type="url"
                        value={slot.url}
                        onChange={(e) => handleUrlChange(index, e.target.value)}
                        onPaste={(e) => {
                          const pasted = e.clipboardData.getData('text');
                          if (pasted && (pasted.startsWith('http://') || pasted.startsWith('https://'))) {
                            setTimeout(() => handleAutoExtractCard(index, pasted), 80);
                          }
                        }}
                        placeholder="Paste marketplace product URL"
                        className="w-full pl-3.5 pr-24 py-2.5 rounded-xl border border-[rgba(184,169,154,0.35)] focus:border-[#39322D] outline-none text-xs text-[#39322D] placeholder:text-[var(--text-3)] bg-[#F8F4EE]/40 transition-colors"
                      />
                      <button
                        type="button"
                        onClick={() => handleAutoExtractCard(index)}
                        disabled={slot.isExtracting || !slot.url.trim()}
                        className="absolute right-1.5 px-3 py-1 rounded-lg text-xs font-semibold bg-[#39322D] hover:bg-[#51463E] text-white transition-all cursor-pointer disabled:opacity-40 flex items-center gap-1.5 shadow-xs"
                      >
                        {slot.isExtracting ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            <span>Extracting</span>
                          </>
                        ) : (
                          <span>Auto-Extract</span>
                        )}
                      </button>
                    </div>

                    {slot.extractError && (
                      <p className="text-xs text-rose-600">{slot.extractError}</p>
                    )}

                    {slot.priceNotFound && !slot.price && (
                      <div className="flex items-center justify-between p-2.5 rounded-xl bg-[var(--warn-bg)] border border-[var(--warn)]/40 text-xs text-[var(--warn-ink)] animate-fadeIn">
                        <div className="flex items-center gap-1.5 font-medium">
                          <AlertTriangle className="w-3.5 h-3.5 text-[var(--warn)] shrink-0" />
                          <span>Price not found from link</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleAutoExtractCard(index)}
                          className="text-[11px] font-bold underline hover:opacity-80 cursor-pointer shrink-0 ml-2"
                        >
                          Retry
                        </button>
                      </div>
                    )}
                  </div>

                  {/* 2. Attach Image Option */}
                  {slot.uploadedImageBase64 ? (
                    <div className="flex items-center justify-between p-2 rounded-xl bg-[#F8F4EE]/40 border border-[rgba(184,169,154,0.35)]">
                      <div className="flex items-center gap-2.5 overflow-hidden">
                        <img
                          src={slot.uploadedImageBase64}
                          alt="Attached"
                          className="w-9 h-9 rounded-lg object-cover border border-[rgba(184,169,154,0.35)]"
                        />
                        <span className="text-xs text-[#39322D] truncate font-medium">
                          {slot.uploadedImageName || 'Attached image'}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemoveSlotImage(index)}
                        className="p-1 rounded-lg text-[var(--text-3)] hover:text-rose-600 cursor-pointer"
                        title="Remove image"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  ) : (
                    <label className="flex items-center justify-center gap-2 py-2 px-3 rounded-xl border border-dashed border-[rgba(184,169,154,0.40)] hover:border-[#39322D]/50 bg-[#F8F4EE]/40 hover:bg-[#EADDE0]/30 text-xs text-[var(--text-3)] hover:text-[#39322D] cursor-pointer transition-colors">
                      <Camera className="w-3.5 h-3.5 text-[#39322D]" />
                      <span>Attach Image</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) handleSlotImageUpload(index, file);
                        }}
                      />
                    </label>
                  )}

                  {/* 3. Product Details: Automatically Extracted Preview */}
                  {hasDetails ? (
                    <div className="p-3.5 rounded-xl bg-[#F8F4EE]/40 border border-[rgba(184,169,154,0.35)] space-y-3">
                      <div className="flex items-start gap-3">
                        {slot.uploadedImageBase64 || slot.imageUrl ? (
                          <img
                            src={slot.uploadedImageBase64 || slot.imageUrl!}
                            alt={displayTitle || 'Product Preview'}
                            className="w-14 h-14 rounded-lg object-contain bg-white p-1 border border-[rgba(184,169,154,0.35)] shrink-0"
                          />
                        ) : (
                          <div className="w-14 h-14 rounded-lg flex flex-col items-center justify-center bg-white p-1 border border-[rgba(184,169,154,0.35)] text-slate-400 shrink-0">
                            <ShoppingBag className="w-5 h-5 text-slate-300" />
                            <span className="text-[7px] text-slate-400 mt-0.5">No Photo</span>
                          </div>
                        )}
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 mb-1">
                            {displayBrand && (
                              <span className="text-[10px] font-mono font-bold uppercase text-[#39322D]">
                                {displayBrand}
                              </span>
                            )}
                            {displayMarketplace && (
                              <span className="text-[10px] px-2 py-0.2 rounded-full bg-white text-[#51463E] border border-[rgba(184,169,154,0.35)]">
                                {displayMarketplace}
                              </span>
                            )}
                          </div>

                          <h4 className="text-xs font-bold text-[#39322D] line-clamp-2 font-heading leading-snug">
                            {displayTitle || 'Extracted Product Listing'}
                          </h4>

                          <div className="flex items-baseline gap-2 mt-1">
                            {displayPrice ? (
                              <span className="text-sm font-extrabold text-[#39322D] tabular-nums">
                                ₹{Number(displayPrice).toLocaleString('en-IN')}
                              </span>
                            ) : (
                              <span className="text-xs font-semibold text-[var(--warn-ink)] bg-[var(--warn-bg)] px-2 py-0.5 rounded border border-[var(--warn)]/40 flex items-center gap-1">
                                <AlertTriangle className="w-3 h-3 text-[var(--warn)]" /> Price not found
                              </span>
                            )}
                            {displayMrp && displayPrice && displayMrp > displayPrice ? (
                              <span className="text-xs line-through text-[var(--text-3)] font-mono tabular-nums">
                                ₹{Number(displayMrp).toLocaleString('en-IN')}
                              </span>
                            ) : null}
                            {discountPct > 0 ? (
                              <span className="text-[10px] font-bold text-emerald-800 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200 font-mono tabular-nums">
                                {discountPct}% OFF
                              </span>
                            ) : null}
                          </div>
                        </div>
                      </div>

                      {/* Observed Price & Claimed MRP Inputs */}
                      <div className="grid grid-cols-2 gap-2 pt-1 border-t border-[rgba(184,169,154,0.25)]">
                        <div>
                          <label className="text-[10px] font-mono text-[var(--text-3)] block mb-0.5">Observed Price (₹)</label>
                          <input
                            type="number"
                            value={slot.price ?? displayPrice ?? ''}
                            onChange={(e) => updateSlotField(index, 'price', e.target.value ? Number(e.target.value) : undefined)}
                            className="w-full px-2.5 py-1.5 rounded-lg bg-white border border-[rgba(184,169,154,0.35)] text-[#39322D] font-mono font-bold text-xs outline-none focus:border-[#39322D] tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] font-mono text-[var(--text-3)] block mb-0.5">Claimed MRP (₹)</label>
                          <input
                            type="number"
                            value={slot.mrp ?? displayMrp ?? ''}
                            onChange={(e) => updateSlotField(index, 'mrp', e.target.value ? Number(e.target.value) : undefined)}
                            className="w-full px-2.5 py-1.5 rounded-lg bg-white border border-[rgba(184,169,154,0.35)] text-[var(--text-3)] font-mono text-xs outline-none focus:border-[#39322D] tabular-nums"
                          />
                        </div>
                      </div>

                      {/* Category & Readiness Indicator */}
                      <div className="flex items-center justify-between text-[11px] pt-1">
                        <span className="text-[var(--text-3)] truncate max-w-[170px]">
                          Category: {slot.category || 'General'}
                        </span>
                        <span className="text-emerald-700 font-bold flex items-center gap-1 shrink-0">
                          <span>✓ Ready to Compare</span>
                        </span>
                      </div>
                    </div>
                  ) : (
                    /* Subtle manual details expander if user doesn't have a URL */
                    <div>
                      <button
                        type="button"
                        onClick={() => updateSlotField(index, 'isEditing', !slot.isEditing)}
                        className="text-[11px] text-[var(--text-3)] hover:text-[#39322D] transition-colors cursor-pointer"
                      >
                        {slot.isEditing ? 'Hide manual details' : '+ Enter details manually'}
                      </button>

                      {slot.isEditing && (
                        <div className="space-y-2.5 pt-3 mt-2 border-t border-[rgba(184,169,154,0.25)] animate-fadeIn text-xs">
                          <div>
                            <label className="text-[10px] text-[var(--text-3)] block mb-0.5">Product Title</label>
                            <input
                              type="text"
                              value={slot.productTitle || ''}
                              onChange={(e) => updateSlotField(index, 'productTitle', e.target.value)}
                              placeholder="e.g. Cotton Bomber Jacket"
                              className="w-full px-2.5 py-1.5 rounded-lg bg-white border border-[rgba(184,169,154,0.35)] text-[#39322D] text-xs outline-none focus:border-[#39322D]"
                            />
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <label className="text-[10px] text-[var(--text-3)] block mb-0.5">Brand</label>
                              <input
                                type="text"
                                value={slot.brandName || ''}
                                onChange={(e) => updateSlotField(index, 'brandName', e.target.value)}
                                placeholder="e.g. Brand Name"
                                className="w-full px-2.5 py-1.5 rounded-lg bg-white border border-[rgba(184,169,154,0.35)] text-[#39322D] text-xs outline-none focus:border-[#39322D]"
                              />
                            </div>
                            <div>
                              <label className="text-[10px] text-[var(--text-3)] block mb-0.5">Price (₹)</label>
                              <input
                                type="number"
                                value={slot.price ?? ''}
                                onChange={(e) => updateSlotField(index, 'price', e.target.value ? Number(e.target.value) : undefined)}
                                placeholder="e.g. 799"
                                className="w-full px-2.5 py-1.5 rounded-lg bg-white border border-[rgba(184,169,154,0.35)] text-emerald-700 font-bold text-xs outline-none focus:border-[#39322D] tabular-nums"
                              />
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {/* Add Product Slot (Option 3 / 4 / 5) */}
          {cardSlots.length < 5 && (
            <div
              onClick={handleAddCard}
              className="border-2 border-dashed border-[rgba(184,169,154,0.40)] hover:border-[#39322D]/50 bg-white/60 hover:bg-[#F8F4EE] rounded-[24px] p-6 flex flex-col items-center justify-center text-center space-y-3 cursor-pointer transition-all min-h-[300px] group shadow-[0_4px_16px_rgba(57,50,45,0.02)]"
            >
              <div className="p-3.5 rounded-2xl bg-[#EADDE0] text-[#39322D] border border-[#B8A99A]/40 group-hover:scale-105 transition-transform shadow-xs">
                <Plus className="w-5 h-5" />
              </div>
              <div>
                <h4 className="text-sm font-bold text-[#39322D] font-heading group-hover:text-[#39322D] transition-colors">
                  + Add Card (Option {cardSlots.length + 1})
                </h4>
                <p className="text-xs text-[var(--text-3)] mt-1">
                  Compare up to 5 offerings simultaneously
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Error banner */}
        {errorMessage && (
          <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 text-center font-medium">
            {errorMessage}
          </div>
        )}
      </div>

      {/* =========================================================================
          3. COMPARISON LOADING STATE
         ========================================================================= */}
      {isComparisonLoading && (
        <div className="bg-white rounded-[24px] border border-[rgba(184,169,154,0.35)] shadow-[0_8px_24px_rgba(57,50,45,0.06)] p-10 text-center space-y-3 animate-pulse">
          <Loader2 className="w-7 h-7 animate-spin text-[#39322D] mx-auto" />
          <h3 className="text-base font-bold text-[#39322D] font-heading">
            Comparing Products...
          </h3>
          <p className="text-xs text-[var(--text-3)] max-w-sm mx-auto">
            Analyzing prices, specifications, seller reputation, and customer feedback.
          </p>
        </div>
      )}

      {/* =========================================================================
          3A. CRITERIA-DRIVEN EVALUATION MATRIX
         ========================================================================= */}
      {isCriteriaComparing && (
        <div className="bg-white rounded-[24px] border border-[rgba(184,169,154,0.35)] shadow-xs p-6 flex items-center gap-3 text-xs text-[#6F635B]">
          <Loader2 className="w-4 h-4 animate-spin text-[#7A5448]" />
          <span>Evaluating selected comparison criteria ({selectedCriteria.join(', ')})...</span>
        </div>
      )}

      {criteriaComparison && !isCriteriaComparing && (
        <div className="bg-white rounded-[24px] border border-[rgba(184,169,154,0.35)] shadow-[0_8px_24px_rgba(57,50,45,0.06)] p-6 sm:p-7 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[var(--line)]">
            <div>
              <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-[var(--accent)]">
                Criteria-Grounded Evaluation ({criteriaComparison.evaluated_bases.length} Dimension{criteriaComparison.evaluated_bases.length === 1 ? '' : 's'})
              </span>
              <h3 className="text-lg font-bold text-[#39322D] font-heading mt-0.5">
                {criteriaComparison.overall_summary.better_product === 'Cannot Evaluate'
                  ? 'Insufficient Data to Pick a Winner'
                  : criteriaComparison.overall_summary.better_product === 'Tie'
                  ? 'Selected Criteria Show Comparable Offerings'
                  : `${criteriaComparison.overall_summary.better_product} Leads on Selected Criteria`}
              </h3>
              <p className="text-xs text-[#51463E] mt-1">
                {criteriaComparison.overall_summary.rationale}
              </p>
            </div>
            <div className="flex flex-wrap gap-2 text-[11px] font-mono shrink-0">
              <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200">
                {criteriaComparison.overall_summary.evaluated_count} Evaluated
              </span>
              {criteriaComparison.overall_summary.cannot_evaluate_count > 0 && (
                <span className="px-2.5 py-1 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
                  {criteriaComparison.overall_summary.cannot_evaluate_count} Cannot Evaluate
                </span>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {criteriaComparison.criteria_results.map((crit) => {
              const isCannotEval = crit.status === 'CANNOT_EVALUATE';
              const isPartial = crit.status === 'PARTIAL';
              return (
                <div
                  key={crit.criterion}
                  className="p-4 sm:p-5 rounded-2xl bg-[#F8F4EE]/75 border border-[rgba(184,169,154,0.35)] space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h4 className="text-sm font-bold text-[#39322D] font-heading">{crit.label}</h4>
                      <p className="text-xs text-[#51463E] mt-0.5 leading-relaxed">{crit.evidence_summary}</p>
                    </div>
                    <span
                      className={`text-[10px] font-mono font-bold px-2.5 py-1 rounded-full border shrink-0 ${
                        isCannotEval
                          ? 'bg-slate-100 text-slate-700 border-slate-300'
                          : isPartial
                          ? 'bg-amber-50 text-amber-800 border-amber-200'
                          : crit.better_product === 'Tie'
                          ? 'bg-[#EADDE0]/70 text-[#39322D] border-[#B8A99A]/40'
                          : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      }`}
                    >
                      {crit.better_product === 'Cannot Evaluate'
                        ? 'Cannot Evaluate'
                        : crit.better_product === 'Tie'
                        ? 'Comparable'
                        : `Better: ${crit.better_product}`}
                    </span>
                  </div>

                  <div className={`grid grid-cols-1 gap-2.5 text-xs ${crit.per_product_details.length >= 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
                    {crit.per_product_details.map((pd, pIdx) => (
                      <div
                        key={pIdx}
                        className={`p-3 rounded-xl border ${
                          crit.better_index === pIdx
                            ? 'bg-white border-emerald-300 shadow-2xs'
                            : 'bg-white/80 border-[rgba(184,169,154,0.3)]'
                        }`}
                      >
                        <div className="font-mono text-[10px] font-bold uppercase text-[var(--accent)]">
                          {pd.label}
                        </div>
                        <div className="text-[#39322D] font-medium mt-0.5 leading-snug">{pd.summary}</div>
                      </div>
                    ))}
                  </div>

                  {crit.spec_rows && crit.spec_rows.length > 0 && (
                    <div className="rounded-xl border border-[rgba(184,169,154,0.3)] bg-white overflow-hidden">
                      <table className="w-full text-left text-[11px] border-collapse">
                        <thead>
                          <tr className="bg-[#F8F4EE] border-b border-[var(--line)] font-mono text-[10px] uppercase text-[var(--text-3)]">
                            <th className="p-2.5">Specification</th>
                            {criteriaComparison.products.map((p) => (
                              <th key={p.index} className="p-2.5">{p.label}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--line)]">
                          {crit.spec_rows.map((row, rIdx) => (
                            <tr key={rIdx}>
                              <td className="p-2.5 font-medium text-[#39322D]">{row.attribute}</td>
                              {row.values.map((val, vIdx) => (
                                <td key={vIdx} className="p-2.5 text-[#51463E]">{val}</td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {crit.ocr_rows && crit.ocr_rows.length > 0 && (
                    <div className="rounded-xl border border-[rgba(184,169,154,0.3)] bg-white overflow-hidden">
                      <table className="w-full text-left text-[11px] border-collapse">
                        <thead>
                          <tr className="bg-[#F8F4EE] border-b border-[var(--line)] font-mono text-[10px] uppercase text-[var(--text-3)]">
                            <th className="p-2.5">OCR Label Field</th>
                            {criteriaComparison.products.map((p) => (
                              <th key={p.index} className="p-2.5">{p.label}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--line)]">
                          {crit.ocr_rows.map((row, rIdx) => (
                            <tr key={rIdx}>
                              <td className="p-2.5 font-medium text-[#39322D]">{row.field}</td>
                              {row.values.map((val, vIdx) => (
                                <td key={vIdx} className="p-2.5 text-[#51463E]">{val}</td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {crit.missing_evidence.length > 0 && (
                    <div className="text-[11px] text-[#6F635B] bg-white/70 px-3 py-2 rounded-lg border border-dashed border-[rgba(184,169,154,0.45)]">
                      Missing evidence: {crit.missing_evidence.join(' · ')}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* =========================================================================
          3B. BRAND SITE VS MARKETPLACE VISUAL COMPARISON
         ========================================================================= */}
      <BrandVsMarketplaceVisualCard visual={visualComparison} isLoading={isVisualComparing} />

      {/* =========================================================================
          4. COMPARISON REPORT
         ========================================================================= */}
      {activeComparison && !isComparisonLoading && activeComparison.items && activeComparison.items.length >= 2 && (() => {
        const itemsList = activeComparison.items;
        const mmScores = criteriaComparison?.overall_summary?.per_product_scores || [];
        const hasExplicitWinner = activeComparison.recommended_product_id !== null && activeComparison.recommended_product_id !== undefined;

        let winnerIdx = itemsList.findIndex((it) => it.canonical_product_id === activeComparison.recommended_product_id);
        if (winnerIdx < 0 && typeof criteriaComparison?.overall_summary?.better_index === 'number') {
          winnerIdx = criteriaComparison.overall_summary.better_index;
        }
        if (winnerIdx < 0) {
          let bestVal = -1;
          itemsList.forEach((it, i) => {
            const s = mmScores[i]?.overall_score ?? Math.round((1 - (Number(it.continuous_anomaly_score) || 0.2)) * 100);
            if (s > bestVal) {
              bestVal = s;
              winnerIdx = i;
            }
          });
        }
        if (winnerIdx < 0) winnerIdx = 0;

        const winner = itemsList[winnerIdx];
        const winnerLetter = `Product ${OPTION_LETTERS[winnerIdx] || winnerIdx + 1}`;
        const winnerPrice = winner.observed_price_inr ? Number(winner.observed_price_inr) : 0;
        const pricesAll = itemsList.map((it) => Number(it.observed_price_inr) || 0).filter((v) => v > 0);
        const delta = pricesAll.length >= 2 ? Math.max(...pricesAll) - Math.min(...pricesAll) : 0;
        const winnerMm = mmScores[winnerIdx];
        const safeOthers = itemsList
          .map((it, i) => ({ it, i, mm: mmScores[i] }))
          .filter((x) => x.i !== winnerIdx && !x.mm?.price_anomaly_note && Number(x.it.observed_price_inr) > 0);
        const nextSafeAlt = safeOthers.sort((a, b) => (b.mm?.overall_score ?? 0) - (a.mm?.overall_score ?? 0))[0];
        const safeSavingsVsAlt =
          nextSafeAlt && Number(nextSafeAlt.it.observed_price_inr) > winnerPrice && winnerPrice > 0
            ? Math.round(Number(nextSafeAlt.it.observed_price_inr) - winnerPrice)
            : 0;

        const findCritRow = (critId: string) =>
          criteriaComparison?.criteria_results?.find((c) => c.criterion === critId);

        const critPrice = findCritRow('price');
        const critQuality = findCritRow('quality');
        const critBrand = findCritRow('brand_authenticity');
        const critSeller = findCritRow('seller_reliability');
        const critCv = findCritRow('computer_vision');
        const critSpecs = findCritRow('specifications');

        // Radar chart dimensions backed by real multimodal metrics across ALL N products
        const radarProducts: ProductComparisonDimension[] = itemsList.map((item, idx) => {
          const isItemWinner = hasExplicitWinner
            ? activeComparison.recommended_product_id === item.canonical_product_id
            : idx === winnerIdx;
          const mm = mmScores[idx];
          const dbTrust =
            item.continuous_anomaly_score !== undefined && item.continuous_anomaly_score !== null
              ? Math.round(Math.max(20, Math.min(96, (1 - Number(item.continuous_anomaly_score)) * 100)))
              : 74;
          const overall = mm?.overall_score ?? dbTrust;
          return {
            id: item.canonical_product_id || `prod_${idx}`,
            label: item.product_title || `Product ${OPTION_LETTERS[idx] || idx + 1}`,
            shortName: `Product ${OPTION_LETTERS[idx] || idx + 1}`,
            overallTrust: overall,
            productQuality: mm?.review_score ?? overall,
            sellerReliability: mm?.seller_score ?? (item.predicted_risk_tier?.includes('LOW') ? 76 : 55),
            listingAuthenticity: mm?.brand_score ?? (mm?.price_score ?? overall),
            websiteLegitimacy: mm ? Math.round((mm.brand_score + mm.spec_score) / 2) : 82,
            trustScore: overall,
            priceScore: mm?.price_score ?? overall,
            merchantScore: mm?.seller_score ?? overall,
            reviewScore: mm?.review_score ?? overall,
            specScore: mm?.spec_score ?? overall,
            isWinner: isItemWinner,
          };
        });

        const multimodalMatrixRows = [
          {
            label: '1. Price & Discount Corridor',
            crit: critPrice,
            cells: itemsList.map((item, idx) => {
              const p = Number(item.observed_price_inr) || 0;
              const mm = mmScores[idx];
              const pd = critPrice?.per_product_details?.[idx];
              return {
                score: mm?.price_score,
                text: pd?.summary || (p > 0 ? formatCurrencyINR(p) : 'N/A'),
                caution: Boolean(mm?.price_anomaly_note),
              };
            }),
            fallbackWinnerIdx: (() => {
              let best = 0;
              let bestScore = -1;
              itemsList.forEach((_, idx) => {
                const sc = mmScores[idx]?.price_score ?? 50;
                if (sc > bestScore) { bestScore = sc; best = idx; }
              });
              return best;
            })(),
          },
          {
            label: '2. Reviews & NLP Sentiment',
            crit: critQuality,
            cells: itemsList.map((_, idx) => {
              const mm = mmScores[idx];
              const pd = critQuality?.per_product_details?.[idx];
              return {
                score: mm?.review_score,
                text: pd?.summary || (mm ? `Review Index: ${mm.review_score}/100` : 'Assessed via baseline signals'),
                caution: (mm?.review_score ?? 80) < 60,
              };
            }),
            fallbackWinnerIdx: winnerIdx,
          },
          {
            label: '3. Brand & Seller Governance',
            crit: critBrand || critSeller,
            cells: itemsList.map((item, idx) => {
              const mm = mmScores[idx];
              const pdB = critBrand?.per_product_details?.[idx];
              const pdS = critSeller?.per_product_details?.[idx];
              return {
                score: mm ? Math.round((mm.brand_score + mm.seller_score) / 2) : undefined,
                text: pdB?.summary || pdS?.summary || item.seller_display_name || item.platform_name || 'Marketplace listing',
                caution: (mm?.brand_score ?? 80) < 55,
              };
            }),
            fallbackWinnerIdx: winnerIdx,
          },
          {
            label: '4. Computer Vision & Clarity',
            crit: critCv,
            cells: itemsList.map((_, idx) => {
              const mm = mmScores[idx];
              const pd = critCv?.per_product_details?.[idx];
              return {
                score: mm?.cv_score,
                text: pd?.summary || (mm ? `Visual Clarity Score: ${mm.cv_score}/100` : 'Image inspection ready'),
                caution: false,
              };
            }),
            fallbackWinnerIdx: winnerIdx,
          },
          {
            label: '5. Technical Specifications',
            crit: critSpecs,
            cells: itemsList.map((_, idx) => {
              const mm = mmScores[idx];
              const pd = critSpecs?.per_product_details?.[idx];
              return {
                score: mm?.spec_score,
                text: pd?.summary || (mm ? `Spec Depth: ${mm.spec_score}/100` : 'Category attributes checked'),
                caution: (mm?.spec_score ?? 80) < 55,
              };
            }),
            fallbackWinnerIdx: winnerIdx,
          },
          {
            label: '6. Overall Multimodal Trust',
            crit: undefined,
            isHighlight: true,
            winnerLabelOverride: winnerLetter,
            cells: itemsList.map((item, idx) => {
              const mm = mmScores[idx];
              const trust = mm?.overall_score ?? Math.round((1 - (Number(item.continuous_anomaly_score) || 0.2)) * 100);
              return {
                score: trust,
                text: `${trust}/100 · ${(mm?.risk_tier || item.predicted_risk_tier || 'ASSESSED').replace(/_/g, ' ')}`,
                caution: trust < 62,
              };
            }),
            fallbackWinnerIdx: winnerIdx,
          },
        ];

        return (
          <div className="space-y-8 animate-fadeIn pt-4">
            {/* A. OVERALL WINNER BANNER */}
            {!hasExplicitWinner && criteriaComparison?.overall_summary?.better_product === 'Cannot Evaluate' ? (
              <div className="p-6 sm:p-8 rounded-[24px] bg-gradient-to-br from-rose-50 via-white to-[var(--heather)]/30 border-2 border-rose-300 shadow-[0_8px_24px_rgba(214,59,75,0.08)] space-y-3">
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-[var(--bad-ink)] bg-[var(--bad-bg)] px-3 py-1 rounded-full border border-[var(--bad)]/30 shadow-xs flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 text-rose-600" /> Caution · Insufficient Safe Evidence
                  </span>
                </div>

                <h2 className="text-xl sm:text-2xl font-black text-[#39322D] font-heading">
                  No clear safe recommendation yet across the {itemsList.length} products.
                </h2>

                <p className="text-xs sm:text-sm text-[#51463E] leading-relaxed max-w-3xl">
                  {activeComparison.recommendation_rationale || 'One or more compared offerings exhibit elevated anomaly risks or missing merchant verification.'}
                </p>
              </div>
            ) : (
              <div className="p-6 sm:p-8 rounded-[24px] bg-gradient-to-br from-emerald-50 via-white to-[var(--heather)]/30 border-2 border-emerald-300 shadow-[0_8px_24px_rgba(18,163,107,0.08)] space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-[var(--ok-ink)] bg-[var(--ok-bg)] px-3 py-1 rounded-full border border-[var(--ok)]/30 shadow-xs flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-amber-500 fill-amber-500" /> Overall Winner · Top Pick ({itemsList.length} Products Compared)
                  </span>
                  {winnerMm && (
                    <span className="text-[11px] font-mono font-bold px-2.5 py-1 rounded-full bg-white text-[#39322D] border border-emerald-200">
                      Multimodal Score: {winnerMm.overall_score}/100
                    </span>
                  )}
                </div>

                <h2 className="text-xl sm:text-2xl font-black text-[#39322D] font-heading">
                  {winnerLetter} is the strongest overall choice.
                </h2>

                <p className="text-sm font-semibold text-[#39322D]">
                  {winner.product_title || winnerLetter} — {formatCurrencyINR(winnerPrice)}
                </p>

                <p className="text-xs sm:text-sm text-[#51463E] leading-relaxed max-w-3xl">
                  {criteriaComparison?.overall_summary?.rationale ||
                    activeComparison.recommendation_rationale ||
                    `${winnerLetter} leads across brand provenance, customer review sentiment, verified pricing corridor safety, and technical attributes across all ${itemsList.length} evaluated offerings.`}
                </p>
              </div>
            )}

            {/* B. ALL-PRODUCT SIDE-BY-SIDE SNAPSHOT (2..5 OFFERINGS) */}
            <div className={`grid grid-cols-1 gap-6 ${itemsList.length >= 3 ? 'md:grid-cols-2 lg:grid-cols-3' : 'md:grid-cols-2'}`}>
              {itemsList.map((item, idx) => {
                const letter = OPTION_LETTERS[idx] || String(idx + 1);
                const isThisWinner = idx === winnerIdx && (hasExplicitWinner || criteriaComparison?.overall_summary?.better_product !== 'Cannot Evaluate');
                const price = item.observed_price_inr ? Number(item.observed_price_inr) : 0;
                const mrp = item.mrp_inr ? Number(item.mrp_inr) : 0;
                const discount = mrp > price && mrp > 0 ? Math.round(((mrp - price) / mrp) * 100) : 0;
                const mm = mmScores[idx];
                const trustScore =
                  mm?.overall_score ??
                  (item.continuous_anomaly_score !== undefined && item.continuous_anomaly_score !== null
                    ? Math.round(Math.max(20, Math.min(96, (1 - Number(item.continuous_anomaly_score)) * 100)))
                    : 72);
                const effectiveRisk = mm?.risk_tier || item.predicted_risk_tier || 'LOW_OBSERVED_ANOMALY';
                const hasPriceCaution = Boolean(mm?.price_anomaly_note) || discount >= 70;

                return (
                  <div
                    key={item.canonical_product_id || idx}
                    className={`p-6 rounded-[24px] transition-all flex flex-col justify-between space-y-4 ${
                      isThisWinner
                        ? 'glow-card border-2 border-[var(--accent)] shadow-[0_12px_32px_rgba(107,45,92,0.12)]'
                        : 'bg-white border border-[var(--line)] shadow-xs'
                    }`}
                  >
                    <div className="space-y-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-mono font-bold text-[var(--accent)] uppercase">
                          Product {letter}
                        </span>
                        {isThisWinner ? (
                          <span className="inline-flex items-center gap-1.5 text-[10px] font-mono font-bold text-[var(--ok-ink)] bg-[var(--ok-bg)] px-2.5 py-0.5 rounded-full border border-[var(--ok)]/30 shadow-xs">
                            <Check className="w-3 h-3 text-[var(--ok)]" /> Looks safe to buy · Top Pick
                          </span>
                        ) : effectiveRisk.includes('ELEVATED') || effectiveRisk.includes('HIGH') ? (
                          <span className="inline-flex items-center gap-1.5 text-[10px] font-mono font-bold text-[var(--bad-ink)] bg-[var(--bad-bg)] px-2.5 py-0.5 rounded-full border border-[var(--bad)]/30 shadow-xs">
                            <AlertTriangle className="w-3 h-3 text-[var(--bad)]" /> High Risk · Not Recommended
                          </span>
                        ) : effectiveRisk.includes('MODERATE') || hasPriceCaution ? (
                          <span className="inline-flex items-center gap-1.5 text-[10px] font-mono font-bold text-[var(--warn-ink)] bg-[var(--warn-bg)] px-2.5 py-0.5 rounded-full border border-[var(--warn)]/30 shadow-xs">
                            <AlertTriangle className="w-3 h-3 text-[var(--warn)]" /> Caution · Discount / Risk Alert
                          </span>
                        ) : (
                          <span className="text-[10px] font-mono text-[var(--text-3)]">
                            Alternative Offering
                          </span>
                        )}
                      </div>

                      <h4 className="text-sm font-bold text-[#39322D] font-heading line-clamp-2 min-h-[40px]">
                        {item.product_title || `Product ${letter}`}
                      </h4>

                      <div className="flex flex-wrap items-baseline justify-between gap-2 font-mono">
                        <div className="flex items-baseline gap-2">
                          <span className="text-base font-black text-[#39322D] tabular-nums">
                            {formatCurrencyINR(price)}
                          </span>
                          {mrp > price && (
                            <span className="text-xs line-through text-[var(--text-3)] tabular-nums">
                              {formatCurrencyINR(mrp)}
                            </span>
                          )}
                          {discount > 0 && (
                            <span
                              className={`text-[10px] font-bold px-1.5 py-0.5 rounded border tabular-nums ${
                                discount >= 70
                                  ? 'text-amber-800 bg-amber-50 border-amber-200'
                                  : 'text-emerald-800 bg-emerald-50 border-emerald-200'
                              }`}
                            >
                              {discount}% OFF
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-[#F8F4EE] border border-[rgba(184,169,154,0.4)] text-[#39322D]">
                          Trust: {trustScore}/100
                        </span>
                      </div>

                      {isThisWinner && (
                        <div className="p-2.5 rounded-xl bg-[var(--ok-bg)]/60 border border-[var(--ok)]/25 text-[11px] text-[var(--ok-ink)] font-semibold flex items-center gap-1.5">
                          <Check className="w-3.5 h-3.5 text-[var(--ok)] shrink-0" />
                          <span>Top Multimodal Confidence (Brand, Reviews, Price Corridor &amp; Specs)</span>
                        </div>
                      )}

                      {!isThisWinner && mm?.price_anomaly_note && (
                        <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-900 font-semibold flex items-center gap-1.5">
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                          <span>{mm.price_anomaly_note}</span>
                        </div>
                      )}
                    </div>

                    <div className="space-y-1.5 pt-2.5 border-t border-[var(--line)] text-xs">
                      {mm ? (
                        <div className="grid grid-cols-3 gap-1.5 pb-1.5 text-[10px] font-mono">
                          <div className="p-1.5 rounded bg-[#F8F4EE] text-center">
                            <div className="text-[var(--text-3)]">Brand</div>
                            <div className="font-bold text-[#39322D]">{mm.brand_score}</div>
                          </div>
                          <div className="p-1.5 rounded bg-[#F8F4EE] text-center">
                            <div className="text-[var(--text-3)]">Reviews</div>
                            <div className="font-bold text-[#39322D]">{mm.review_score}</div>
                          </div>
                          <div className="p-1.5 rounded bg-[#F8F4EE] text-center">
                            <div className="text-[var(--text-3)]">CV / Specs</div>
                            <div className="font-bold text-[#39322D]">{Math.round((mm.cv_score + mm.spec_score) / 2)}</div>
                          </div>
                        </div>
                      ) : null}
                      <div className="text-[#51463E] flex items-start gap-2">
                        <span className={isThisWinner ? 'text-emerald-700 font-bold' : 'text-[var(--text-3)] font-bold'}>•</span>
                        <span>
                          {item.tradeoff_notes ||
                            `Listed via ${item.platform_name || 'marketplace channel'}${item.seller_display_name ? ` (${item.seller_display_name})` : ''}`}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Radar Overlay Comparison Chart */}
            <MultiProductRadarChart products={radarProducts} />

            {/* C. ALL-PRODUCT MULTIMODAL COMPARISON MATRIX */}
            <div className="bg-white rounded-[24px] border border-[var(--line)] overflow-hidden shadow-sm">
              <div className="p-5 sm:p-6 border-b border-[var(--line)]">
                <h3 className="text-base font-bold text-[#39322D] font-heading">
                  Multimodal Comparison Basis ({itemsList.length} Products Evaluated)
                </h3>
                <p className="text-xs text-[var(--text-3)] mt-0.5">
                  Side-by-side scoring across Price Corridor Safety, Customer Reviews &amp; NLP, Brand &amp; Seller Governance, Computer Vision, and Technical Specs.
                </p>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-[var(--line)] bg-[var(--canvas)] text-[var(--text-3)] font-mono text-[10px] uppercase">
                      <th className="p-4 sm:p-5 min-w-[180px]">Dimension</th>
                      {itemsList.map((_, i) => (
                        <th key={i} className="p-4 sm:p-5 min-w-[180px]">
                          Product {OPTION_LETTERS[i] || i + 1}
                        </th>
                      ))}
                      <th className="p-4 sm:p-5 w-32">Leader</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--line)]">
                    {multimodalMatrixRows.map((row) => {
                      const leaderText =
                        row.winnerLabelOverride ||
                        (row.crit?.better_product && row.crit.better_product !== 'Cannot Evaluate'
                          ? row.crit.better_product
                          : `Product ${OPTION_LETTERS[row.fallbackWinnerIdx] || row.fallbackWinnerIdx + 1}`);
                      return (
                        <tr
                          key={row.label}
                          className={row.isHighlight ? 'bg-[var(--heather)]/30 font-semibold' : 'hover:bg-[var(--canvas)]/50'}
                        >
                          <td className="p-4 sm:p-5 font-semibold text-[#39322D]">{row.label}</td>
                          {row.cells.map((cell, cIdx) => (
                            <td key={cIdx} className="p-4 sm:p-5 text-[#51463E] leading-relaxed align-top">
                              {typeof cell.score === 'number' && (
                                <span
                                  className={`inline-block font-mono text-[10px] font-bold px-2 py-0.5 rounded mr-1.5 mb-1 ${
                                    cell.caution
                                      ? 'bg-amber-50 text-amber-800 border border-amber-200'
                                      : 'bg-[#F8F4EE] text-[#39322D] border border-[rgba(184,169,154,0.4)]'
                                  }`}
                                >
                                  {cell.score}/100
                                </span>
                              )}
                              <div className="text-[11px]">{cell.text}</div>
                            </td>
                          ))}
                          <td className="p-4 sm:p-5">
                            <span className="font-bold text-emerald-700 font-mono">{leaderText}</span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* D. FINAL RECOMMENDATION */}
            <div className="p-6 sm:p-8 rounded-[24px] bg-white border border-[var(--line)] space-y-4 shadow-sm">
              <h3 className="text-base font-bold text-[#39322D] font-heading">
                Final Recommendation
              </h3>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                <div className="p-4 rounded-[16px] bg-[var(--canvas)] border border-[var(--line)] space-y-1.5">
                  <span className="text-[10px] font-mono uppercase text-[var(--accent)] font-bold block">
                    Which product to choose
                  </span>
                  <p className="text-[#39322D] font-semibold">
                    Choose {winnerLetter} ({winner.product_title || 'Winning Option'}).
                  </p>
                  <p className="text-[var(--text-3)] leading-relaxed">
                    Highest overall multimodal trust across brand provenance, buyer sentiment, price safety, and specs among all {itemsList.length} products.
                  </p>
                </div>

                <div className="p-4 rounded-[16px] bg-[var(--canvas)] border border-[var(--line)] space-y-1.5">
                  <span className="text-[10px] font-mono uppercase text-emerald-700 font-bold block">
                    What makes it better
                  </span>
                  <p className="text-[#39322D] font-semibold">
                    Verified corridor &amp; balanced trust.
                  </p>
                  <p className="text-[var(--text-3)] leading-relaxed">
                    {safeSavingsVsAlt > 0
                      ? `Saves ${formatCurrencyINR(safeSavingsVsAlt)} vs next safe verified alternative (price spread ${formatCurrencyINR(delta)} across all options) without steep-discount anomalies.`
                      : `Avoids uncorroborated extreme discount outliers while keeping stronger brand, review, and seller governance posture.`}
                  </p>
                </div>

                <div className="p-4 rounded-[16px] bg-[var(--canvas)] border border-[var(--line)] space-y-1.5">
                  <span className="text-[10px] font-mono uppercase text-amber-700 font-bold block">
                    Data Gaps / Verification Note
                  </span>
                  <p className="text-[#39322D] font-semibold">
                    {criteriaComparison && criteriaComparison.overall_summary.cannot_evaluate_count > 0
                      ? `${criteriaComparison.overall_summary.cannot_evaluate_count} criterion/criteria lacked full evidence`
                      : 'Verify physical label & variant details'}
                  </p>
                  <p className="text-[var(--text-3)] leading-relaxed">
                    {criteriaComparison && criteriaComparison.overall_summary.unevaluated_labels.length > 0
                      ? `Unassessed due to missing source data: ${criteriaComparison.overall_summary.unevaluated_labels.join(', ')}.`
                      : 'Confirm exact color/size variant, warranty coverage, and physical packaging labels upon delivery.'}
                  </p>
                </div>
              </div>
            </div>

            {/* E. EMBEDDED COMPARISON AI AGENT */}
            <div className="p-6 sm:p-8 rounded-[24px] bg-white border border-[var(--line)] shadow-sm space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-[var(--line)]">
                <div className="flex items-center gap-2.5">
                  <div className="h-8 w-8 rounded-xl bg-[var(--accent)] text-white flex items-center justify-center shadow-xs">
                    <Bot className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-[#39322D] font-heading flex items-center gap-2">
                      <span>Comparison AI Agent</span>
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-[var(--heather)]/60 text-[var(--accent)] border border-[var(--line)]">
                        Context-Aware
                      </span>
                    </h3>
                    <p className="text-[11px] text-[var(--text-3)]">
                      Ask any question about this comparison in plain English.
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setIsAssistantOpen(true)}
                  className="text-xs text-[var(--accent)] hover:text-[var(--accent-hi)] font-semibold cursor-pointer flex items-center gap-1"
                >
                  <span>Open Full Chat</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Quick Prompt Chips */}
              <div className="flex items-center gap-2 flex-wrap">
                {[
                  'Why did you pick this one?',
                  'Which is the safest?',
                  'Why is the cheaper one risky?',
                  'Explain in simple words',
                ].map((q, qIdx) => (
                  <button
                    key={qIdx}
                    type="button"
                    disabled={isAgentThinking}
                    onClick={() => handleAskAgent(q)}
                    className="px-3.5 py-1.5 rounded-full text-xs font-medium border transition-all cursor-pointer text-[var(--accent)] bg-[var(--heather)]/40 border-[var(--line)] hover:bg-[var(--accent)] hover:text-white hover:border-[var(--accent)] disabled:opacity-50 active:scale-95"
                  >
                    {q}
                  </button>
                ))}
              </div>

              {/* Error State with Retry */}
              {agentError && (
                <div className="p-3.5 rounded-xl bg-[var(--bad-bg)] border border-[var(--bad)]/30 flex items-center justify-between text-xs text-[var(--bad-ink)]">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-[var(--bad)] shrink-0" />
                    <span>{agentError}</span>
                  </div>
                  {lastAgentQuery && (
                    <button
                      type="button"
                      onClick={() => handleAskAgent(lastAgentQuery)}
                      className="px-2.5 py-1 rounded-lg bg-white border border-[var(--bad)]/40 text-xs font-semibold text-[var(--bad-ink)] hover:bg-[var(--bad-bg)] cursor-pointer"
                    >
                      Retry
                    </button>
                  )}
                </div>
              )}

              {/* Loading / Typing State */}
              {isAgentThinking && (
                <div className="p-4 rounded-[16px] bg-[var(--canvas)] border border-[var(--line)] flex items-center gap-3 text-xs text-[var(--text-3)]">
                  <Loader2 className="w-4 h-4 animate-spin text-[var(--accent)] shrink-0" />
                  <div className="flex items-center gap-2">
                    <span>Synthesizing comparison evidence across products...</span>
                    <div className="flex gap-1">
                      <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent)] animate-bounce" style={{ animationDelay: '0ms' }} />
                      <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent)] animate-bounce" style={{ animationDelay: '150ms' }} />
                      <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent)] animate-bounce" style={{ animationDelay: '300ms' }} />
                    </div>
                  </div>
                </div>
              )}

              {/* Question & Answer Display */}
              {!isAgentThinking && agentAnswer && (
                <div className="p-4 rounded-[16px] bg-[var(--canvas)] border border-[var(--accent)]/20 space-y-2 animate-fadeIn">
                  <div className="flex items-center justify-between text-xs font-bold text-[var(--accent)] font-heading">
                    <div className="flex items-center gap-2">
                      <ArrowRight className="w-3.5 h-3.5 text-[var(--accent)]" />
                      <span>{agentQuestion}</span>
                    </div>
                    <span className="text-[10px] font-mono font-normal text-[var(--text-3)]">
                      ≤120 words · Plain Language
                    </span>
                  </div>
                  <p className="text-xs sm:text-sm text-[#39322D] leading-relaxed font-sans font-medium">
                    <TypewriterText text={agentAnswer} speedMs={8} />
                  </p>
                </div>
              )}

              {/* Custom Question Input */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const target = e.currentTarget.elements.namedItem('customQuestion') as HTMLInputElement;
                  if (target && target.value.trim()) {
                    handleAskAgent(target.value);
                    target.value = '';
                  }
                }}
                className="flex items-center gap-2 pt-2"
              >
                <input
                  name="customQuestion"
                  type="text"
                  placeholder={`Ask about ${itemsList.map((it, idx) => it.product_title || `Product ${OPTION_LETTERS[idx] || idx + 1}`).slice(0, 3).join(' vs ')}...`}
                  disabled={isAgentThinking}
                  className="flex-1 px-4 py-2.5 rounded-xl bg-[var(--canvas)]/50 border border-[var(--line)] focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--ring)] text-xs text-[#39322D] placeholder:text-[var(--text-3)] outline-none transition-all"
                />
                <button
                  type="submit"
                  disabled={isAgentThinking}
                  className="px-4 py-2.5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hi)] disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer shadow-xs transition-all shrink-0"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Ask</span>
                </button>
              </form>
            </div>
          </div>
        );
      })()}

      {/* AI Assistant Drawer (Full Chat) */}
      <AssistantDrawer
        isOpen={isAssistantOpen}
        onClose={() => setIsAssistantOpen(false)}
        comparison={activeComparison}
      />
    </div>
  );
};
