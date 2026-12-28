import { z } from 'zod'
import { ORDER_STATUS, PAYMENT_METHODS } from '../constants/index.js'

export const validateCouponSchema = z.object({
  code: z.string().trim().min(2, 'Coupon code is required').max(30),
  subtotal: z.number().nonnegative().optional(),
})

export const shippingAddressSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name is required').max(100),
  phone: z
    .string()
    .trim()
    .min(8, 'Valid phone number is required')
    .max(20),
  email: z.string().trim().email().optional().or(z.literal('')),
  line1: z.string().trim().min(4, 'Street address is required').max(200),
  line2: z.string().trim().max(200).optional().default(''),
  city: z.string().trim().min(2, 'City is required').max(80),
  state: z.string().trim().max(80).optional().default(''),
  pincode: z.string().trim().min(5, 'Valid pincode is required').max(12),
  instructions: z.string().trim().max(300).optional().default(''),
})

export const createOrderSchema = z.object({
  shippingAddress: shippingAddressSchema,
  deliverySlot: z.string().trim().min(2, 'Delivery slot is required').max(100),
  paymentMethod: z
    .enum(Object.values(PAYMENT_METHODS))
    .optional()
    .default(PAYMENT_METHODS.COD),
  couponCode: z.string().trim().max(30).nullable().optional(),
  idempotencyKey: z.string().trim().max(100).optional(),
  // Optional fallback if client passes items explicitly; prices are ALWAYS ignored & fetched from DB
  items: z
    .array(
      z.object({
        productId: z.string().trim().min(1),
        quantity: z.number().int().min(1).max(20),
      })
    )
    .optional(),
})

export const updateOrderStatusSchema = z.object({
  orderStatus: z.enum(Object.values(ORDER_STATUS)),
})

