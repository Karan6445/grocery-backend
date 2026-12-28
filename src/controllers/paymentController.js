import crypto from 'node:crypto'
import mongoose from 'mongoose'
import { env } from '../config/env.js'
import { ORDER_STATUS, PAYMENT_METHODS, PAYMENT_STATUS } from '../constants/index.js'
import { Cart, Coupon, Order, Product, getEffectivePrice } from '../models/index.js'
import {
  calculateDeliveryCharge,
  validateAndCalculateCoupon,
} from '../services/pricingService.js'
import { ApiError } from '../utils/ApiError.js'
import { sendResponse } from '../utils/ApiResponse.js'
import { asyncHandler } from '../utils/asyncHandler.js'

const hasLiveRazorpayKeys = () =>
  Boolean(env.razorpayKeyId && env.razorpayKeySecret)

function generateOrderNumber() {
  const now = new Date()
  const yy = now.getFullYear().toString().slice(-2)
  const mm = String(now.getMonth() + 1).padStart(2, '0')
  const rand = crypto.randomInt(100000, 999999)
  return `FM${yy}${mm}-${rand}`
}

function signDemoIntent({ razorpayOrderId, userId, amountPaise }) {
  const secret = env.razorpayKeySecret || env.jwtAccessSecret || 'freshmart-demo-key'
  return crypto
    .createHmac('sha256', secret)
    .update(`${razorpayOrderId}|${userId}|${amountPaise}`)
    .digest('hex')
}

function safeHexCompare(a, b) {
  if (!a || !b) return false
  const bufA = Buffer.from(String(a), 'utf8')
  const bufB = Buffer.from(String(b), 'utf8')
  if (bufA.length !== bufB.length) return false
  return crypto.timingSafeEqual(bufA, bufB)
}

async function computeAuthoritativeCartTotal(userId, requestedCouponCode) {
  const cart = await Cart.findOne({ user: userId }).populate('items.product')
  if (!cart || cart.items.length === 0) {
    throw new ApiError(400, 'Your cart is empty. Add products before paying.')
  }

  let subtotal = 0
  for (const item of cart.items) {
    const prod = item.product
    if (!prod || !prod.isActive) {
      throw new ApiError(400, 'One or more items in your cart are unavailable.')
    }
    if (prod.stock < item.quantity) {
      throw new ApiError(
        400,
        `Insufficient stock for ${prod.name}. Only ${prod.stock} left.`
      )
    }
    subtotal += getEffectivePrice(prod) * item.quantity
  }

  const effectiveCoupon = requestedCouponCode ?? cart.couponCode ?? null
  let discount = 0
  let appliedCouponCode = null

  if (effectiveCoupon) {
    const { coupon, discount: d } = await validateAndCalculateCoupon(
      effectiveCoupon,
      subtotal,
      { throwOnInvalid: true }
    )
    discount = d
    appliedCouponCode = coupon.code
  }

  const deliveryCharge = calculateDeliveryCharge(subtotal)
  const totalAmount = Math.max(0, subtotal - discount + deliveryCharge)

  return {
    cart,
    subtotal,
    discount,
    deliveryCharge,
    totalAmount,
    appliedCouponCode,
    amountPaise: Math.round(totalAmount * 100),
  }
}

export const getPaymentConfig = asyncHandler(async (req, res) => {
  const live = hasLiveRazorpayKeys()
  return sendResponse(res, 200, 'Payment config fetched', {
    razorpayKeyId: env.razorpayKeyId || null,
    mode: live ? 'live_test' : 'demo',
    methods: {
      cod: true,
      razorpay: Boolean(env.razorpayKeyId),
    },
  })
})

export const createRazorpayOrder = asyncHandler(async (req, res) => {
  if (!env.razorpayKeyId) {
    throw new ApiError(
      400,
      'Razorpay Key ID is not configured on the server. Add RAZORPAY_KEY_ID to backend/.env.'
    )
  }

  const { couponCode } = req.body || {}
  const totals = await computeAuthoritativeCartTotal(req.user._id, couponCode)

  if (totals.amountPaise < 100) {
    throw new ApiError(400, 'Minimum online payment amount is ₹1.')
  }

  const receipt = `rcpt_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`

  // Real Razorpay REST API mode (when both Key ID & Key Secret are set in backend/.env)
  if (hasLiveRazorpayKeys()) {
    const auth = Buffer.from(`${env.razorpayKeyId}:${env.razorpayKeySecret}`).toString('base64')
    const response = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: totals.amountPaise,
        currency: 'INR',
        receipt,
        notes: {
          userId: req.user._id.toString(),
          couponCode: totals.appliedCouponCode || '',
        },
      }),
    })

    const rzpData = await response.json()
    if (!response.ok) {
      throw new ApiError(
        502,
        rzpData?.error?.description || 'Failed to create Razorpay order.'
      )
    }

    return sendResponse(res, 201, 'Razorpay order created', {
      mode: 'live_test',
      keyId: env.razorpayKeyId,
      razorpayOrder: {
        id: rzpData.id,
        amount: rzpData.amount,
        currency: rzpData.currency,
        receipt: rzpData.receipt,
      },
      totals: {
        subtotal: totals.subtotal,
        discount: totals.discount,
        deliveryCharge: totals.deliveryCharge,
        totalAmount: totals.totalAmount,
      },
    })
  }

  // Test/Dummy Simulation mode (only RAZORPAY_KEY_ID configured, no Key Secret yet)
  const demoOrderId = `order_demo_${crypto.randomBytes(8).toString('hex')}`
  const demoToken = signDemoIntent({
    razorpayOrderId: demoOrderId,
    userId: req.user._id.toString(),
    amountPaise: totals.amountPaise,
  })

  return sendResponse(res, 201, 'Razorpay test payment session created (demo mode)', {
    mode: 'demo',
    keyId: env.razorpayKeyId,
    razorpayOrder: {
      id: demoOrderId,
      amount: totals.amountPaise,
      currency: 'INR',
      receipt,
    },
    demoToken,
    totals: {
      subtotal: totals.subtotal,
      discount: totals.discount,
      deliveryCharge: totals.deliveryCharge,
      totalAmount: totals.totalAmount,
    },
  })
})

export const verifyRazorpayPayment = asyncHandler(async (req, res) => {
  const {
    razorpay_order_id,
    razorpay_payment_id,
    razorpay_signature,
    demoToken,
    methodLabel = 'Razorpay Test',
    shippingAddress,
    deliverySlot,
    couponCode,
  } = req.body

  const idempotencyKey =
    req.get('Idempotency-Key')?.trim() || req.body.idempotencyKey?.trim() || undefined

  if (idempotencyKey) {
    const existing = await Order.findOne({ user: req.user._id, idempotencyKey })
    if (existing) {
      return sendResponse(res, 200, 'Order already confirmed', { order: existing })
    }
  }

  // Also prevent replaying the same Razorpay payment ID
  const duplicatePayment = await Order.findOne({
    'paymentDetails.razorpayPaymentId': razorpay_payment_id,
  })
  if (duplicatePayment) {
    return sendResponse(res, 200, 'Payment already recorded', { order: duplicatePayment })
  }

  const isLiveMode = hasLiveRazorpayKeys() && !String(razorpay_order_id).startsWith('order_demo_')
  let verifiedMode = 'demo'

  if (isLiveMode) {
    const expected = crypto
      .createHmac('sha256', env.razorpayKeySecret)
      .update(`${razorpay_order_id}|${razorpay_payment_id}`)
      .digest('hex')

    if (!safeHexCompare(expected, razorpay_signature)) {
      throw new ApiError(400, 'Payment signature verification failed. Order not placed.')
    }
    verifiedMode = 'live_test'
  } else {
    // Verify demo intent token came from our backend and matches this user & cart total
    const totalsCheck = await computeAuthoritativeCartTotal(req.user._id, couponCode)
    const expectedDemoToken = signDemoIntent({
      razorpayOrderId: razorpay_order_id,
      userId: req.user._id.toString(),
      amountPaise: totalsCheck.amountPaise,
    })
    if (!safeHexCompare(expectedDemoToken, demoToken)) {
      throw new ApiError(400, 'Invalid or tampered test payment session.')
    }
    verifiedMode = 'demo'
  }

  const session = await mongoose.startSession()
  let createdOrder = null

  try {
    await session.withTransaction(async () => {
      const cart = await Cart.findOne({ user: req.user._id }).session(session)
      if (!cart || cart.items.length === 0) {
        throw new ApiError(400, 'Your cart is empty.')
      }

      const orderItems = []
      let subtotal = 0

      for (const item of cart.items) {
        const updatedProduct = await Product.findOneAndUpdate(
          { _id: item.product, isActive: true, stock: { $gte: item.quantity } },
          { $inc: { stock: -item.quantity } },
          { new: true, session }
        )

        if (!updatedProduct) {
          throw new ApiError(
            400,
            'Insufficient stock for one or more items in your cart.'
          )
        }

        const unitPrice = getEffectivePrice(updatedProduct)
        subtotal += unitPrice * item.quantity

        orderItems.push({
          product: updatedProduct._id,
          name: updatedProduct.name,
          slug: updatedProduct.slug,
          image: updatedProduct.images?.[0] || '',
          unit: updatedProduct.unit,
          price: unitPrice,
          quantity: item.quantity,
        })
      }

      const effectiveCouponCode = couponCode ?? cart.couponCode ?? null
      let discount = 0
      let appliedCouponCode = null

      if (effectiveCouponCode) {
        const { coupon, discount: d } = await validateAndCalculateCoupon(
          effectiveCouponCode,
          subtotal,
          { throwOnInvalid: true }
        )
        const updatedCoupon = await Coupon.findOneAndUpdate(
          {
            _id: coupon._id,
            $or: [{ usageLimit: null }, { $expr: { $lt: ['$usedCount', '$usageLimit'] } }],
          },
          { $inc: { usedCount: 1 } },
          { new: true, session }
        )
        if (!updatedCoupon) {
          throw new ApiError(400, `Coupon "${coupon.code}" usage limit has been reached.`)
        }
        discount = d
        appliedCouponCode = coupon.code
      }

      const deliveryCharge = calculateDeliveryCharge(subtotal)
      const totalAmount = Math.max(0, subtotal - discount + deliveryCharge)

      const [order] = await Order.create(
        [
          {
            orderNumber: generateOrderNumber(),
            user: req.user._id,
            items: orderItems,
            shippingAddress: {
              ...shippingAddress,
              email: shippingAddress.email || req.user.email,
            },
            subtotal,
            discount,
            deliveryCharge,
            totalAmount,
            couponCode: appliedCouponCode,
            paymentMethod: PAYMENT_METHODS.RAZORPAY,
            paymentStatus: PAYMENT_STATUS.PAID,
            paymentDetails: {
              razorpayOrderId: razorpay_order_id,
              razorpayPaymentId: razorpay_payment_id,
              signatureVerified: true,
              mode: verifiedMode,
              methodLabel,
            },
            orderStatus: ORDER_STATUS.CONFIRMED,
            deliverySlot,
            ...(idempotencyKey ? { idempotencyKey } : {}),
          },
        ],
        { session }
      )

      createdOrder = order

      cart.items = []
      cart.couponCode = null
      cart.subtotal = 0
      await cart.save({ session })
    })
  } finally {
    await session.endSession()
  }

  return sendResponse(res, 201, 'Payment verified and order confirmed!', {
    order: createdOrder,
  })
})

