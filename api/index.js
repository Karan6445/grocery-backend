import app from '../src/app.js'
import { connectDatabase } from '../src/config/database.js'

export default async function handler(req, res) {
  // Let CORS preflight requests return immediately without waiting for DB cold start
  if (req.method === 'OPTIONS') {
    return app(req, res)
  }

  try {
    await connectDatabase()
    return app(req, res)
  } catch (err) {
    console.error('[VERCEL] Database connection failed:', err.message)
    return res.status(500).json({
      success: false,
      message: 'Database connection error. Please check server configuration.',
      errors: [],
    })
  }
}
