
import dns from 'node:dns'
import mongoose from 'mongoose'
import { env } from './env.js'

// Reuse connection state across warm serverless invocations
const globalCache = globalThis

if (!globalCache.__freshmartMongoCache) {
  globalCache.__freshmartMongoCache = {
    connection: null,
    promise: null,
    listenersRegistered: false,
  }
}

const cache = globalCache.__freshmartMongoCache

function applyPublicDnsFallback(customServers) {
  const servers = customServers
    ? customServers.split(',').map(s => s.trim()).filter(Boolean)
    : ['8.8.8.8', '1.1.1.1']

  dns.setServers(servers)

  console.log(
    `[DB] Using DNS servers: ${servers.join(', ')}`
  )
}

function registerConnectionListeners() {
  if (cache.listenersRegistered) return

  cache.listenersRegistered = true

  mongoose.connection.on('connected', () => {
    console.log(
      `[DB] MongoDB connected: ${mongoose.connection.host}/${mongoose.connection.name}`
    )
  })

  mongoose.connection.on('error', err => {
    console.error('[DB] MongoDB error:', err.message)
  })

  mongoose.connection.on('disconnected', () => {
    console.warn('[DB] MongoDB disconnected')
    cache.connection = null
  })

  mongoose.connection.on('reconnected', () => {
    console.log('[DB] MongoDB reconnected')
  })
}

export function validateMongoUri(uri = env.mongoUri) {
  if (!uri || !uri.trim()) {
    throw new Error('MONGODB_URI is missing in backend environment variables')
  }

  if (uri.includes('<') || uri.includes('>')) {
    throw new Error('MONGODB_URI contains placeholder values')
  }

  if (
    !uri.startsWith('mongodb://') &&
    !uri.startsWith('mongodb+srv://')
  ) {
    throw new Error('Invalid MONGODB_URI format')
  }
}

export async function connectDatabase(uri = env.mongoUri) {
  validateMongoUri(uri)

  registerConnectionListeners()

  // Existing active connection
  if (mongoose.connection.readyState === 1) {
    cache.connection = mongoose.connection
    return cache.connection
  }

  // Existing connection attempt
  if (cache.promise) {
    return cache.promise
  }

  mongoose.set('strictQuery', true)

  // Public DNS fallback only for local development
  if (uri.startsWith('mongodb+srv://') && !env.isVercel) {
    if (process.env.DNS_SERVERS) {
      applyPublicDnsFallback(process.env.DNS_SERVERS)
    } else {
      const servers = dns.getServers()

      const loopbackOnly =
        !servers.length ||
        servers.every(s =>
          s === '127.0.0.1' ||
          s === '::1' ||
          s.startsWith('127.')
        )

      if (loopbackOnly) {
        applyPublicDnsFallback()
      }
    }
  }

  const options = {
    maxPoolSize: env.isVercel ? 5 : 10,
    minPoolSize: 0,
    serverSelectionTimeoutMS: 10000,
    connectTimeoutMS: 10000,
    socketTimeoutMS: 45000,
    bufferCommands: false,
  }

  cache.promise = (async () => {
    try {
      const connection = await mongoose.connect(uri, options)

      cache.connection = connection.connection

      console.log(
        `[DB] Connection ready: ${mongoose.connection.name}`
      )

      return cache.connection

    } catch (error) {
      cache.connection = null

      console.error(
        '[DB] MongoDB connection failed:',
        error.message
      )

      if (
        /not whitelisted|Could not connect to any servers|SSL alert/i.test(
          error.message
        )
      ) {
        console.error(
          '[DB] Check MongoDB Atlas -> Security -> Network Access and verify your deployment IP access configuration.'
        )
      }

      throw error

    } finally {
      cache.promise = null
    }
  })()

  return cache.promise
}

export async function disconnectDatabase() {
  cache.connection = null
  cache.promise = null

  if (mongoose.connection.readyState !== 0) {
    await mongoose.connection.close()
  }
}
