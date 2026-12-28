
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

// Trust Vercel reverse proxy
app.set('trust proxy', 1)

// Allowed frontend origins
const allowedOrigins = [
  'https://grocery-frontends.vercel.app',
  ...(env.clientOrigins || []),
  'http://localhost:5173',
  'http://localhost:3000',
]

// Remove trailing slashes and duplicate origins
const normalizedOrigins = [
  ...new Set(allowedOrigins.map(origin => origin.replace(/\/+$/, ''))),
]

// CORS configuration
const corsOptions = {
  origin(origin, callback) {
    // Allow server-to-server and requests without Origin
    if (!origin) {
      return callback(null, true)
    }

    const cleanOrigin = origin.replace(/\/+$/, '')

    const isAllowed = normalizedOrigins.includes(cleanOrigin)

    const isLocalhost =
      /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(cleanOrigin)

    const isVercelPreview =
      env.allowVercelPreviews &&
      /^https:\/\/[a-z0-9-]+\.vercel\.app$/i.test(cleanOrigin)

    if (isAllowed || isLocalhost || isVercelPreview) {
      return callback(null, true)
    }

    console.warn(`[CORS] Blocked origin: ${origin}`)
    return callback(new Error('Origin not allowed by CORS'))
  },

  credentials: true,

  methods: [
    'GET',
    'POST',
    'PUT',
    'PATCH',
    'DELETE',
    'OPTIONS',
  ],

  allowedHeaders: [
    'Content-Type',
    'Authorization',
    'Accept',
    'Idempotency-Key',
    'X-Requested-With',
  ],

  optionsSuccessStatus: 204,
}

// CORS must run before other middleware
app.use(cors(corsOptions))

// Security headers
app.use(
  helmet({
    crossOriginResourcePolicy: {
      policy: 'cross-origin',
    },
  })
)

// Logging
app.use(morgan(env.isProd ? 'combined' : 'dev'))

// Body parsers
app.use(express.json({ limit: '1mb' }))
app.use(express.urlencoded({ extended: true, limit: '1mb' }))
app.use(cookieParser())

// Handle database connection for each serverless invocation
// MongoDB connection helper should reuse an existing connection.
app.use(async (req, res, next) => {
  if (req.method === 'OPTIONS') {
    return res.sendStatus(204)
  }

  try {
    await connectDatabase()
    return next()
  } catch (error) {
    console.error('[DB] Connection failed:', error.message)
    return next(error)
  }
})

// Sanitize request
app.use(sanitizeRequest)

// API rate limiter
app.use('/api', apiLimiter)

// Health check
app.get('/api/v1/health', (req, res) => {
  const dbStateMap = {
    0: 'disconnected',
    1: 'connected',
    2: 'connecting',
    3: 'disconnecting',
  }

  const dbStatus =
    dbStateMap[mongoose.connection.readyState] || 'unknown'

  return sendResponse(res, 200, 'FreshMart API is running', {
    status: 'ok',
    environment: env.nodeEnv,
    database: dbStatus,
    timestamp: new Date().toISOString(),
  })
})

// API routes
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

// Root endpoint
app.get('/', (req, res) => {
  return sendResponse(res, 200, 'Welcome to the FreshMart REST API', {
    version: '1.0.0',
    health: '/api/v1/health',
  })
})

// 404 handler
app.use(notFound)

// Centralized error handler
app.use(errorHandler)

// Export Express application for Vercel
export default app
