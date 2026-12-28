import dns from 'node:dns'
import mongoose from 'mongoose'
import { env } from './env.js'

let listenersRegistered = false
let pendingConnection = null

function isLoopbackOnlyDns(servers = []) {
  if (!servers.length) return true
  return servers.every(
    (s) => s === '127.0.0.1' || s === '::1' || s.startsWith('127.')
  )
}

function applyPublicDnsFallback(customServers) {
  const servers = customServers
    ? customServers
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : ['8.8.8.8', '1.1.1.1']

  dns.setServers(servers)
  console.log(`[DB] Using DNS servers for MongoDB SRV lookup: ${servers.join(', ')}`)
}

function registerConnectionListeners() {
  if (listenersRegistered) return
  listenersRegistered = true

  mongoose.connection.on('connected', () => {
    console.log(
      `[DB] MongoDB connected: ${mongoose.connection.host}/${mongoose.connection.name}`
    )
  })

  mongoose.connection.on('error', (err) => {
    console.error('[DB] MongoDB connection error:', err.message)
  })

  mongoose.connection.on('disconnected', () => {
    console.warn('[DB] MongoDB disconnected.')
  })

  mongoose.connection.on('reconnected', () => {
    console.log('[DB] MongoDB reconnected.')
  })
}

export function validateMongoUri(uri = env.mongoUri) {
  if (!uri || !uri.trim()) {
    throw new Error(
      'MONGODB_URI is missing. Add your MongoDB Atlas connection string to backend/.env'
    )
  }
  if (uri.includes('<') || uri.includes('>')) {
    throw new Error(
      'MONGODB_URI still contains placeholder values (<...>). Replace them with your real Atlas credentials, cluster hostname, and database name in backend/.env'
    )
  }
  if (!uri.startsWith('mongodb://') && !uri.startsWith('mongodb+srv://')) {
    throw new Error('MONGODB_URI must start with mongodb:// or mongodb+srv://')
  }
}

export async function connectDatabase(uri = env.mongoUri) {
  validateMongoUri(uri)
  registerConnectionListeners()

  if (mongoose.connection.readyState === 1) {
    return mongoose.connection
  }

  if (pendingConnection) {
    return pendingConnection
  }

  mongoose.set('strictQuery', true)

  // Only override DNS preemptively on local Windows machines, never on Vercel serverless
  if (uri.startsWith('mongodb+srv://') && !env.isVercel) {
    if (process.env.DNS_SERVERS) {
      applyPublicDnsFallback(process.env.DNS_SERVERS)
    } else if (isLoopbackOnlyDns(dns.getServers())) {
      applyPublicDnsFallback()
    }
  }

  const options = {
    maxPoolSize: env.isVercel ? 5 : 10,
    serverSelectionTimeoutMS: 8000,
    socketTimeoutMS: 45000,
    bufferCommands: false,
  }

  pendingConnection = (async () => {
    try {
      const conn = await mongoose.connect(uri, options)
      return conn.connection
    } catch (err) {
      const isSrvDnsError =
        uri.startsWith('mongodb+srv://') &&
        !env.isVercel &&
        /querySrv|ECONNREFUSED|ESERVFAIL|ETIMEOUT|ENOTFOUND/i.test(err.message)

      if (isSrvDnsError && !process.env.DNS_SERVERS) {
        console.warn('[DB] SRV DNS lookup failed, retrying with public DNS (8.8.8.8, 1.1.1.1)...')
        applyPublicDnsFallback()
        const conn = await mongoose.connect(uri, options)
        return conn.connection
      }

      if (
        /SSL alert number 80|ERR_SSL_TLSV1_ALERT_INTERNAL_ERROR|not whitelisted|Could not connect to any servers/i.test(
          err.message
        )
      ) {
        console.error(
          '[DB] Atlas rejected the TLS connection. Ensure 0.0.0.0/0 (for Vercel) or your current IP is Active in MongoDB Atlas -> Security -> Network Access.'
        )
      }

      throw err
    } finally {
      pendingConnection = null
    }
  })()

  return pendingConnection
}

export async function disconnectDatabase() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.connection.close()
  }
}
