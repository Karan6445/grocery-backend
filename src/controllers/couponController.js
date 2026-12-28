import { Cart, Coupon } from '../models/index.js'
import { validateAndCalculateCoupon } from '../services/pricingService.js'
import { sendResponse } from '../utils/ApiResponse.js'
import { asyncHandler } from '../utils/asyncHandler.js'

export const getCoupons = asyncHandler(async (req, res) => {
  const now = new Date()
  const coupons = await Coupon.find({
    isActive: true,
    expiryDate: { $gt: now },
  })
    .select('code description discountType discountValue minimumOrderAmount maximumDiscount expiryDate')
    .sort({ minimumOrderAmount: 1 })

  return sendResponse(res, 200, 'Active coupons fetched successfully', {
    coupons,
  })
})

export const validateCoupon = asyncHandler(async (req, res) => {
  const { code, subtotal: providedSubtotal } = req.body

  let subtotal = providedSubtotal
  if (typeof subtotal !== 'number') {
    const cart = req.user ? await Cart.findOne({ user: req.user._id }) : null
    subtotal = cart?.subtotal || 0
  }

  const { coupon, discount } = await validateAndCalculateCoupon(code, subtotal, {
    throwOnInvalid: true,
  })

  // If authenticated user has a cart, save the validated coupon code onto it
  if (req.user) {
    await Cart.findOneAndUpdate(
      { user: req.user._id },
      { $set: { couponCode: coupon.code } }
    )
  }

  return sendResponse(res, 200, `Coupon ${coupon.code} applied successfully`, {
    coupon: {
      code: coupon.code,
      description: coupon.description,
      discountType: coupon.discountType,
      discountValue: coupon.discountValue,
      minimumOrderAmount: coupon.minimumOrderAmount,
      maximumDiscount: coupon.maximumDiscount,
    },
    discount,
    subtotal,
  })
})

