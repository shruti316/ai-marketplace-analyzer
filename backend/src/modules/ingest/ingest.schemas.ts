import { z } from 'zod';

export const ingestReviewItemSchema = z.object({
  rating: z.number().min(1).max(5).optional(),
  text: z.string().min(1, 'Review text cannot be empty'),
  date: z.string().optional(),
  author: z.string().optional(),
  source: z.string().optional(),
});

export const ingestPayloadSchema = z.object({
  url: z.string().url('A valid product URL is required'),
  source: z.enum(['browser_extension', 'server_fetch', 'catalogue', 'user_input']).default('browser_extension'),
  title: z.string().optional(),
  price: z.number().positive().optional().nullable(),
  mrp: z.number().positive().optional().nullable(),
  discount: z.number().min(0).max(100).optional().nullable(),
  images: z.array(z.string()).max(10).optional().default([]),
  reviews: z.array(ingestReviewItemSchema).optional().default([]),
  seller: z.string().optional().nullable(),
  description: z.string().optional().nullable(),
  category: z.string().optional().nullable(),
  brand: z.string().optional().nullable(),
});

export type IngestPayload = z.infer<typeof ingestPayloadSchema>;
export type IngestReviewItem = z.infer<typeof ingestReviewItemSchema>;
