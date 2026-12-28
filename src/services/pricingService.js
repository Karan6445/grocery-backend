import { DELIVERY_CONFIG } from '../constants/index.js'
import { Coupon, getEffectivePrice } from '../models/index.js'
import { ApiError } from '../utils/ApiError.js'

export function calculateDeliveryCharge(subtotal) {
  if (subtotal <= 0) return 0
  return subtotal >= DELIVERY_CONFIG.FREE_DELIVERY_THRESHOLD
    ? 0
    : DELIVERY_CONFIG.DEFAULT_DELIVERY_FEE
}

export async function validateAndCalculateCoupon(code, subtotal, { throwOnInvalid = true } = {}) {
  if (!code) {
    return { coupon: null, discount: 0 }
  }
  const normalized = String(code).trim().toUpperCase()
  const coupon = await Coupon.findOne({ code: normalized })

  const fail = (status, msg) => {
    if (throwOnInvalid) throw new ApiError(status, msg)
    return { coupon: null, discount: 0, error: msg }
  }

  if (!coupon || !coupon.isActive) {
    return fail(404, `Coupon "${normalized}" is invalid or inactive.`)
  }
  if (coupon.expiryDate && coupon.expiryDate < new Date()) {
    return fail(400, `Coupon "${normalized}" has expired.`)
  }
  if (coupon.usageLimit !== null && coupon.usedCount >= coupon.usageLimit) {
    return fail(400, `Coupon "${normalized}" usage limit has been reached.`)
  }
  if (subtotal < coupon.minimumOrderAmount) {
    return fail(
      400,
      `Add ₹${Math.ceil(coupon.minimumOrderAmount - subtotal)} more to apply "${normalized}".`
    )
  }

  let discount = 0
  if (coupon.discountType === 'percent') {
    discount = Math.round((subtotal * coupon.discountValue) / 100)
    if (coupon.maximumDiscount !== null) {
      discount = Math.min(discount, coupon.maximumDiscount)
    }
  } else {
    discount = Math.min(coupon.discountValue, subtotal)
  }

  return { coupon, discount }
}

export async function buildCartSummary(cart) {
  const validItems = []
  let subtotal = 0
  let originalSubtotal = 0

  for (const item of cart.items || []) {
    const prod = item.product
    if (!prod || !prod.isActive) continue

    const unitPrice = getEffectivePrice(prod)
    const mrp = prod.price
    const qty = item.quantity
    const lineTotal = unitPrice * qty

    subtotal += lineTotal
    originalSubtotal += mrp * qty

    validItems.push({
      id: prod._id.toString(),
      productId: prod._id.toString(),
      slug: prod.slug,
      name: prod.name,
      brand: prod.brand,
      category: prod.category?.slug || '',
      unit: prod.unit,
      image: prod.images?.[0] || '',
      price: unitPrice,
      originalPrice: mrp,
      stock: prod.stock,
      quantity: qty,
      lineTotal,
    })
  }

  const productSavings = Math.max(0, originalSubtotal - subtotal)
  const deliveryCharge = calculateDeliveryCharge(subtotal)

  let couponDiscount = 0
  let appliedCoupon = null
  if (cart.couponCode && subtotal > 0) {
    const res = await validateAndCalculateCoupon(cart.couponCode, subtotal, {
      throwOnInvalid: false,
    })
    if (res.coupon) {
      couponDiscount = res.discount
      appliedCoupon = {
        code: res.coupon.code,
        discountType: res.coupon.discountType,
        discountValue: res.coupon.discountValue,
        minimumOrderAmount: res.coupon.minimumOrderAmount,
        description: res.coupon.description,
      }
    }
  }

  const totalAmount = Math.max(0, subtotal - couponDiscount + deliveryCharge)
  const totalItems = validItems.reduce((sum, i) => sum + i.quantity, 0)
  const freeDeliveryThreshold = DELIVERY_CONFIG.FREE_DELIVERY_THRESHOLD
  const freeDeliveryRemaining = Math.max(0, freeDeliveryThreshold - subtotal)

  return {
    items: validItems,
    totalItems,
    subtotal,
    originalSubtotal,
    productSavings,
    couponCode: appliedCoupon ? appliedCoupon.code : null,
    appliedCoupon,
    couponDiscount,
    deliveryCharge,
    totalAmount,
    totalSavings: productSavings + couponDiscount,
    freeDeliveryThreshold,
    freeDeliveryRemaining,
  }
}

