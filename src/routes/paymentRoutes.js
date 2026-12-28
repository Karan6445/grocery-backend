import { Router } from 'express'
import { z } from 'zod'
import {
  createRazorpayOrder,
  getPaymentConfig,
  verifyRazorpayPayment,
} from '../controllers/paymentController.js'
import { authenticate } from '../middleware/auth.js'
import { validate } from '../middleware/validate.js'
import { shippingAddressSchema } from '../validators/orderValidators.js'

const createRzpOrderSchema = z.object({
  couponCode: z.string().trim().max(30).nullable().optional(),
})

const verifyRzpPaymentSchema = z.object({
  razorpay_order_id: z.string().trim().min(3),
  razorpay_payment_id: z.string().trim().min(3),
  razorpay_signature: z.string().trim().optional().default(''),
  demoToken: z.string().trim().optional().default(''),
  methodLabel: z.string().trim().max(60).optional().default('Razorpay Test'),
  shippingAddress: shippingAddressSchema,
  deliverySlot: z.string().trim().min(2).max(100),
  couponCode: z.string().trim().max(30).nullable().optional(),
  idempotencyKey: z.string().trim().max(100).optional(),
})

const router = Router()

router.get('/config', getPaymentConfig)
router.post('/razorpay/create-order', authenticate, validate(createRzpOrderSchema), createRazorpayOrder)
router.post('/razorpay/verify', authenticate, validate(verifyRzpPaymentSchema), verifyRazorpayPayment)

export default router

