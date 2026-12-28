import { Router } from 'express'
import { getCoupons, validateCoupon } from '../controllers/couponController.js'
import { validate } from '../middleware/validate.js'
import { validateCouponSchema } from '../validators/orderValidators.js'
import jwt from 'jsonwebtoken'
import { env } from '../config/env.js'
import { User } from '../models/index.js'

const router = Router()

// Optional auth so logged-in users automatically persist validated coupon on their DB cart
async function optionalAuth(req, res, next) {
  const header = req.headers.authorization || ''
  if (header.startsWith('Bearer ')) {
    try {
      const payload = jwt.verify(header.slice(7).trim(), env.jwtAccessSecret)
      const user = await User.findById(payload.sub)
      if (user && user.isActive) req.user = user
    } catch {
      // Ignore invalid token for public coupon check
    }
  }
  next()
}

router.get('/', getCoupons)
router.post('/validate', optionalAuth, validate(validateCouponSchema), validateCoupon)

export default router

