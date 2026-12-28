import app from '../src/app.js'
import { connectDatabase } from '../src/config/database.js'
import { env } from '../src/config/env.js'

function isAllowedOrigin(origin) {
  if (!origin) return false
  const clean = origin.replace(/\/+$/, '')
  return (
    env.clientOrigins.includes(clean) ||
    /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(clean) ||
    (env.allowVercelPreviews && /^https:\/\/[a-z0-9-]+\.vercel\.app$/i.test(clean))
  )
}

// Classify DB error without ever leaking secrets, URIs, or stack traces
function classifyDbError(message = '') {
  if (/MONGODB_URI is missing/i.test(message)) return 'MISSING_MONGODB_URI'
  if (/placeholder values/i.test(message)) return 'PLACEHOLDER_MONGODB_URI'
  if (/must start with mongodb/i.test(message)) return 'INVALID_MONGODB_URI'
  if (/bad auth|authentication failed/i.test(message)) return 'ATLAS_AUTH_FAILED'
  if (/querySrv|ENOTFOUND|ESERVFAIL/i.test(message)) return 'DNS_SRV_ERROR'
  if (/SSL alert number 80|not whitelisted|Could not connect to any servers|ServerSelection/i.test(message)) {
    return 'ATLAS_IP_OR_NETWORK_BLOCKED'
  }
  return 'DATABASE_CONNECTION_ERROR'
}

export default async function handler(req, res) {
  // Let CORS preflight requests return immediately without waiting for DB cold start
  if (req.method === 'OPTIONS') {
    return app(req, res)
  }

  try {
    await connectDatabase()
    return app(req, res)
  } catch (err) {
    const code = classifyDbError(err?.message)
    console.error(`[VERCEL] Database connection failed (${code}):`, err.message)

    // Ensure CORS headers are present even when returning a DB startup error
    const origin = req.headers?.origin
    if (isAllowedOrigin(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin)
      res.setHeader('Access-Control-Allow-Credentials', 'true')
      res.setHeader('Vary', 'Origin')
    }

    return res.status(500).json({
      success: false,
      message: 'Database connection error. Please check server configuration.',
      code,
      errors: [],
    })
  }
}
