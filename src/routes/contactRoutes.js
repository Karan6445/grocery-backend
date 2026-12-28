import { Router } from 'express'
import jwt from 'jsonwebtoken'
import { z } from 'zod'
import { env } from '../config/env.js'
import { submitContactMessage } from '../controllers/contactController.js'
import { authLimiter } from '../middleware/rateLimiter.js'
import { validate } from '../middleware/validate.js'
import { User } from '../models/index.js'

const contactSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(100),
  email: z.string().trim().toLowerCase().email('Please provide a valid email address'),
  subject: z.string().trim().max(150).optional().default('General Inquiry'),
  message: z
    .string()
    .trim()
    .min(5, 'Message must be at least 5 characters')
    .max(2000, 'Message cannot exceed 2000 characters'),
})

async function optionalAuth(req, res, next) {
  const header = req.headers.authorization || ''
  if (header.startsWith('Bearer ')) {
    try {
      const payload = jwt.verify(header.slice(7).trim(), env.jwtAccessSecret)
      const user = await User.findById(payload.sub)
      if (user && user.isActive) req.user = user
    } catch {
      // Allow guests to submit contact messages cleanly
    }
  }
  next()
}

const router = Router()

router.post('/', authLimiter, optionalAuth, validate(contactSchema), submitContactMessage)

export default router

