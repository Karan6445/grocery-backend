import { Router } from 'express'
import {
  changePassword,
  getMe,
  login,
  logout,
  refreshToken,
  register,
} from '../controllers/authController.js'
import { authenticate } from '../middleware/auth.js'
import { authLimiter } from '../middleware/rateLimiter.js'
import { validate } from '../middleware/validate.js'
import {
  changePasswordSchema,
  loginSchema,
  registerSchema,
} from '../validators/authValidators.js'

const router = Router()

router.post('/register', authLimiter, validate(registerSchema), register)
router.post('/login', authLimiter, validate(loginSchema), login)
router.post('/logout', logout)
router.post('/refresh-token', refreshToken)
router.get('/me', authenticate, getMe)
router.put('/change-password', authenticate, validate(changePasswordSchema), changePassword)

export default router

