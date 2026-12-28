import express from 'express'
import cors from 'cors'
import helmet from 'helmet'
import morgan from 'morgan'
import cookieParser from 'cookie-parser'
import mongoose from 'mongoose'
import { env } from './config/env.js'
import { connectDatabase } from './config/database.js'
import { apiLimiter } from './middleware/rateLimiter.js'
import { sanitizeRequest } from './middleware/sanitize.js'
import { notFound } from './middleware/notFound.js'
import { errorHandler } from './middleware/errorHandler.js'
import { sendResponse } from './utils/ApiResponse.js'
import authRoutes from './routes/authRoutes.js'
import categoryRoutes from './routes/categoryRoutes.js'
import productRoutes from './routes/productRoutes.js'
import cartRoutes from './routes/cartRoutes.js'
import wishlistRoutes from './routes/wishlistRoutes.js'
import couponRoutes from './routes/couponRoutes.js'
import orderRoutes from './routes/orderRoutes.js'
import userRoutes from './routes/userRoutes.js'
import adminRoutes from './routes/adminRoutes.js'
import paymentRoutes from './routes/paymentRoutes.js'
import contactRoutes from './routes/contactRoutes.js'

const app = express()

// Required behind Vercel / reverse proxies so express-rate-limit reads real client IP
app.set('trust proxy', 1)

// Security headers
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  })
)

// CORS allowlist supporting cookie credentials (normalizes trailing slashes)
app.use(
  cors({
    origin(origin, callback) {
      if (!origin) return callback(null, true)
      const clean = origin.replace(/\/+$/, '')
      const allowedExact = env.clientOrigins.includes(clean)
      const allowedLocalhost = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(clean)
      const allowedPreview =
        env.allowVercelPreviews && /^https:\/\/[a-z0-9-]+\.vercel\.app$/i.test(clean)
      if (allowedExact || allowedLocalhost || allowedPreview) {
        return callback(null, true)
      }
      return callback(new Error('Origin not allowed by CORS'))
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Idempotency-Key'],
  })
)

// Logging
if (!env.isProd) {
  app.use(morgan('dev'))
} else {
  app.use(morgan('combined'))
}

// Body parsers with strict size limits
app.use(express.json({ limit: '1mb' }))
app.use(express.urlencoded({ extended: true, limit: '1mb' }))
app.use(cookieParser())

// Connect MongoDB before processing API requests (skip CORS preflight)
app.use(async (req, res, next) => {
  if (req.method === 'OPTIONS') return next()
  try {
    await connectDatabase()
    next()
  } catch (error) {
    console.error('[DB] Request connection failed:', error.message)
    next(error)
  }
})

// NoSQL injection key sanitization
app.use(sanitizeRequest)

// Global API rate limiter
app.use('/api', apiLimiter)

// Health check route
app.get('/api/v1/health', (req, res) => {
  const dbStateMap = {
    0: 'disconnected',
    1: 'connected',
    2: 'connecting',
    3: 'disconnecting',
  }
  const dbStatus = dbStateMap[mongoose.connection.readyState] || 'unknown'

  return sendResponse(res, 200, 'FreshMart API is running', {
    status: 'ok',
    environment: env.nodeEnv,
    database: dbStatus,
    timestamp: new Date().toISOString(),
  })
})

// API v1 routes
app.use('/api/v1/auth', authRoutes)
app.use('/api/v1/categories', categoryRoutes)
app.use('/api/v1/products', productRoutes)
app.use('/api/v1/cart', cartRoutes)
app.use('/api/v1/wishlist', wishlistRoutes)
app.use('/api/v1/coupons', couponRoutes)
app.use('/api/v1/orders', orderRoutes)
app.use('/api/v1/users', userRoutes)
app.use('/api/v1/admin', adminRoutes)
app.use('/api/v1/payments', paymentRoutes)
app.use('/api/v1/contact', contactRoutes)

// Root info endpoint
app.get('/', (req, res) => {
  return sendResponse(res, 200, 'Welcome to the FreshMart REST API', {
    version: '1.0.0',
    health: '/api/v1/health',
  })
})

// 404 + Centralized error handler
app.use(notFound)
app.use(errorHandler)

export default app

