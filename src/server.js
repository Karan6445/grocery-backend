import app from './app.js'
import { env } from './config/env.js'
import { connectDatabase, disconnectDatabase } from './config/database.js'

const startServer = async () => {
  await connectDatabase()

  const server = app.listen(env.port, () => {
    console.log(
      `[SERVER] FreshMart backend running on http://localhost:${env.port} (${env.nodeEnv})`
    )
    console.log(`[SERVER] Health check: http://localhost:${env.port}/api/v1/health`)
  })

  server.on('error', async (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(
        `[SERVER] Port ${env.port} is already in use. Stop the existing process on port ${env.port} or set a different PORT in backend/.env.`
      )
    } else {
      console.error('[SERVER] Server error:', err.message)
    }
    try {
      await disconnectDatabase()
    } catch {
      // Ignore disconnect errors on startup failure
    }
    process.exit(1)
  })

  const shutdown = async (signal) => {
    console.log(`\n[SERVER] ${signal} received. Closing server gracefully...`)
    server.close(async () => {
      try {
        await disconnectDatabase()
      } catch (err) {
        console.error('[DB] Error closing MongoDB connection:', err.message)
      }
      console.log('[SERVER] HTTP server closed.')
      process.exit(0)
    })
  }

  process.on('SIGINT', () => shutdown('SIGINT'))
  process.on('SIGTERM', () => shutdown('SIGTERM'))
}

startServer().catch((err) => {
  console.error('[STARTUP] Failed to start FreshMart backend:', err.message)
  process.exit(1)
})
