import { z } from 'zod';

export const COMPARISON_CRITERIA = [
  'price',
  'quality',
  'specifications',
  'brand_authenticity',
  'computer_vision',
  'packaging_ocr',
  'seller_reliability',
  'overall',
] as const;

export const comparisonCriterionSchema = z.enum(COMPARISON_CRITERIA);
export type ComparisonCriterion = z.infer<typeof comparisonCriterionSchema>;

export const createComparisonSchema = z.object({
  title: z.string().trim().min(1).max(255).optional().default('Product Trust Comparison'),
  canonical_product_ids: z
    .array(z.string().trim().min(1))
    .min(2, 'At least 2 products are required to generate a comparison')
    .max(5, 'A maximum of 5 products can be compared simultaneously')
    .refine(items => new Set(items).size === items.length, {
      message: 'Product comparison list must contain unique canonical product identifiers'
    }),
  custom_products: z.array(z.object({
    canonical_product_id: z.string(),
    product_title: z.string().optional(),
    brand: z.string().optional(),
    category: z.string().optional(),
    observed_price_inr: z.number().optional(),
    mrp_inr: z.number().optional(),
    marketplace: z.string().optional(),
    main_image_url: z.string().optional(),
    url: z.string().max(2000).optional(),
    seller_name: z.string().max(250).nullable().optional(),
    fulfillment_type: z.string().max(200).nullable().optional(),
    seller_rating: z.number().min(0).max(5).nullable().optional(),
    claimed_star_rating: z.number().min(0).max(5).nullable().optional(),
    ratings_count: z.number().nonnegative().nullable().optional(),
    specifications: z.record(z.string(), z.string()).optional(),
    reviews: z.array(z.string().max(2000)).max(20).optional(),
    images: z.array(z.string().max(15 * 1024 * 1024)).max(6).optional(),
    multimodal_score: z.number().min(0).max(100).optional(),
  })).optional(),
  selected_criteria: z.array(comparisonCriterionSchema).optional(),
});

export type CreateComparisonInput = z.infer<typeof createComparisonSchema>;

const criteriaProductSchema = z.object({
  id: z.string().optional(),
  url: z.string().url('Invalid product URL').max(2000).optional(),
  product_title: z.string().max(500).optional(),
  brand: z.string().max(150).optional(),
  category: z.string().max(150).optional(),
  marketplace: z.string().max(150).optional(),
  observed_price_inr: z.number().nonnegative().nullable().optional(),
  mrp_inr: z.number().nonnegative().nullable().optional(),
  seller_name: z.string().max(250).nullable().optional(),
  fulfillment_type: z.string().max(200).nullable().optional(),
  seller_rating: z.number().min(0).max(5).nullable().optional(),
  claimed_star_rating: z.number().min(0).max(5).nullable().optional(),
  ratings_count: z.number().nonnegative().nullable().optional(),
  specifications: z.record(z.string(), z.string()).optional(),
  images: z.array(z.string().max(15 * 1024 * 1024)).max(6).optional().default([]),
  reviews: z.array(z.string().max(2000)).max(20).optional().default([]),
  ocr_fields: z.record(z.string(), z.any()).optional(),
});

export const criteriaComparisonSchema = z.object({
  selected_criteria: z.array(comparisonCriterionSchema).min(1, 'Select at least one comparison criterion').default(['overall']),
  products: z.array(criteriaProductSchema).min(2, 'At least 2 products are required').max(5),
});

export type CriteriaComparisonInput = z.infer<typeof criteriaComparisonSchema>;

export const comparisonQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10)
});

export type ComparisonQueryParams = z.infer<typeof comparisonQuerySchema>;

const visualProductSideSchema = z.object({
  url: z.string().url('Invalid product URL').max(2000).optional(),
  title: z.string().max(300).optional(),
  marketplace: z.string().max(120).optional(),
  price_inr: z.number().nonnegative().optional().nullable(),
  images: z.array(z.string().max(15 * 1024 * 1024)).max(6).optional().default([]),
});

export const visualCompareSchema = z.object({
  brand_product: visualProductSideSchema,
  marketplace_product: visualProductSideSchema,
});

export type VisualCompareInput = z.infer<typeof visualCompareSchema>;
