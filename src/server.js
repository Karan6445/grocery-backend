
import app from './app.js'
import { env } from './config/env.js'
import { connectDatabase, disconnectDatabase } from './config/database.js'

// Vercel serverless deployment:
// Export the Express app. Do not call app.listen().
export default app

// Local development server only
if (process.env.VERCEL !== '1') {
  const startServer = async () => {
    try {
      await connectDatabase()

      const server = app.listen(env.port, () => {
        console.log(
          `[SERVER] FreshMart backend running on http://localhost:${env.port} (${env.nodeEnv})`
        )

        console.log(
          `[SERVER] Health check: http://localhost:${env.port}/api/v1/health`
        )
      })

      server.on('error', async (err) => {
        console.error('[SERVER] Server error:', err.message)

        try {
          await disconnectDatabase()
        } catch (error) {
          console.error('[DB] Disconnect error:', error.message)
        }

        process.exit(1)
      })

      const shutdown = async (signal) => {
        console.log(`[SERVER] ${signal} received. Shutting down...`)

        server.close(async () => {
          try {
            await disconnectDatabase()
          } catch (error) {
            console.error('[DB] Disconnect error:', error.message)
          }

          console.log('[SERVER] HTTP server closed.')
          process.exit(0)
        })
      }

      process.on('SIGINT', () => shutdown('SIGINT'))
      process.on('SIGTERM', () => shutdown('SIGTERM'))

    } catch (error) {
      console.error('[STARTUP] Failed to start:', error.message)
      process.exit(1)
    }
  }

  startServer()
}
