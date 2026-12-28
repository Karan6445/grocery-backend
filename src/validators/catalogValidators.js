import { z } from 'zod'

const slugRegex = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

export const createCategorySchema = z.object({
  name: z.string().trim().min(2).max(80),
  slug: z.string().trim().toLowerCase().regex(slugRegex, 'Slug must be URL-friendly').optional(),
  description: z.string().trim().max(300).optional().default(''),
  image: z.string().trim().url('Image must be a valid URL').optional().or(z.literal('')),
  icon: z.string().trim().max(40).optional().default('Leaf'),
  tint: z.string().trim().max(20).optional().default('#DCFCE7'),
  isActive: z.boolean().optional().default(true),
})

export const updateCategorySchema = createCategorySchema.partial()

export const createProductSchema = z.object({
  name: z.string().trim().min(2).max(140),
  slug: z.string().trim().toLowerCase().regex(slugRegex, 'Slug must be URL-friendly').optional(),
  description: z.string().trim().min(5).max(1500),
  brand: z.string().trim().min(1).max(80),
  category: z.string().trim().min(1, 'Category ID or slug is required'),
  images: z.array(z.string().trim().url('Each image must be a valid URL')).min(1),
  price: z.number().nonnegative(),
  discountPrice: z.number().nonnegative().nullable().optional(),
  stock: z.number().int().nonnegative().default(0),
  unit: z.string().trim().min(1).max(40),
  badge: z.string().trim().max(40).optional().default(''),
  dealType: z.enum(['daily', 'weekend', 'bogo', 'seasonal', 'limited']).nullable().optional(),
  origin: z.string().trim().max(120).optional().default(''),
  shelfLife: z.string().trim().max(120).optional().default(''),
  highlights: z.array(z.string().trim().max(120)).optional().default([]),
  nutrition: z.record(z.string(), z.string()).nullable().optional(),
  isFeatured: z.boolean().optional().default(false),
  isBestSeller: z.boolean().optional().default(false),
  isActive: z.boolean().optional().default(true),
})

export const updateProductSchema = createProductSchema.partial()

export const createReviewSchema = z.object({
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().min(3, 'Review comment must be at least 3 characters').max(600),
})

