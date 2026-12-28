
import fs from 'node:fs'
import dotenv from 'dotenv'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const envPath = path.resolve(__dirname, '../../.env')

// Load local environment variables
if (fs.existsSync(envPath)) {
  dotenv.config({ path: envPath })
}

const normalizeOrigin = (url = '') =>
  url.trim().replace(/\/+$/, '')

const parseOrigins = (raw = '') =>
  raw
    .split(',')
    .map(normalizeOrigin)
    .filter(Boolean)

const isVercel = process.env.VERCEL === '1'

const isProd =
  process.env.NODE_ENV === 'production' || isVercel

const cookieSecure =
  process.env.COOKIE_SECURE === 'true'
    ? true
    : process.env.COOKIE_SECURE === 'false'
      ? false
      : isProd

const clientOrigins = parseOrigins(
  process.env.CLIENT_URL ||
  'http://localhost:5173,http://localhost:3000'
)

export const env = {
  port: Number(process.env.PORT) || 5000,

  nodeEnv: process.env.NODE_ENV || (
    isVercel ? 'production' : 'development'
  ),

  isProd,
  isVercel,

  clientOrigins,

  allowVercelPreviews:
    process.env.ALLOW_VERCEL_PREVIEWS === 'true',

  mongoUri: (process.env.MONGODB_URI || '').trim(),

  jwtAccessSecret:
    (process.env.JWT_ACCESS_SECRET || '').trim(),

  jwtRefreshSecret:
    (process.env.JWT_REFRESH_SECRET || '').trim(),

  jwtAccessExpiresIn:
    process.env.JWT_ACCESS_EXPIRES_IN || '15m',

  jwtRefreshExpiresIn:
    process.env.JWT_REFRESH_EXPIRES_IN || '7d',

  cookieSecure,

  cookieSameSite:
    process.env.COOKIE_SAME_SITE ||
    (isProd && cookieSecure ? 'none' : 'lax'),

  razorpayKeyId: (
    process.env.RAZORPAY_KEY_ID ||
    process.env.VITE_RAZORPAY_KEY_ID ||
    ''
  ).trim(),

  razorpayKeySecret:
    (process.env.RAZORPAY_KEY_SECRET || '').trim(),
}
