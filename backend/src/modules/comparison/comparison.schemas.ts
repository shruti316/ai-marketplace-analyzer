import { z } from 'zod';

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
  })).optional(),
});

export type CreateComparisonInput = z.infer<typeof createComparisonSchema>;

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
