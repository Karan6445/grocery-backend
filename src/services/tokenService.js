import crypto from 'node:crypto'
import jwt from 'jsonwebtoken'
import { env } from '../config/env.js'
import { COOKIE_NAMES } from '../constants/index.js'
import { RefreshToken, User } from '../models/index.js'
import { ApiError } from '../utils/ApiError.js'

const DURATION_UNITS = {
  s: 1000,
  m: 60 * 1000,
  h: 60 * 60 * 1000,
  d: 24 * 60 * 60 * 1000,
}

function parseDurationMs(expr, fallbackMs) {
  if (typeof expr === 'number') return expr
  const match = /^(\d+)([smhd])$/i.exec(String(expr || '').trim())
  if (!match) return fallbackMs
  return Number(match[1]) * DURATION_UNITS[match[2].toLowerCase()]
}

export function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex')
}

export function signAccessToken(user) {
  return jwt.sign(
    {
      sub: user._id.toString(),
      role: user.role,
      email: user.email,
    },
    env.jwtAccessSecret,
    { expiresIn: env.jwtAccessExpiresIn }
  )
}

export function signRefreshToken(user) {
  return jwt.sign(
    {
      sub: user._id.toString(),
      jti: crypto.randomUUID(),
    },
    env.jwtRefreshSecret,
    { expiresIn: env.jwtRefreshExpiresIn }
  )
}

export function getRefreshCookieOptions() {
  const maxAge = parseDurationMs(env.jwtRefreshExpiresIn, 7 * 24 * 60 * 60 * 1000)
  return {
    httpOnly: true,
    secure: env.cookieSecure,
    sameSite: env.cookieSameSite,
    path: '/api/v1/auth',
    maxAge,
  }
}

export function setRefreshCookie(res, refreshToken) {
  res.cookie(COOKIE_NAMES.REFRESH_TOKEN, refreshToken, getRefreshCookieOptions())
}

export function clearRefreshCookie(res) {
  res.clearCookie(COOKIE_NAMES.REFRESH_TOKEN, {
    httpOnly: true,
    secure: env.cookieSecure,
    sameSite: env.cookieSameSite,
    path: '/api/v1/auth',
  })
}

export async function issueTokenPair(user, req, res) {
  const accessToken = signAccessToken(user)
  const refreshToken = signRefreshToken(user)
  const maxAge = parseDurationMs(env.jwtRefreshExpiresIn, 7 * 24 * 60 * 60 * 1000)

  await RefreshToken.create({
    user: user._id,
    tokenHash: hashToken(refreshToken),
    expiresAt: new Date(Date.now() + maxAge),
    userAgent: req.get('user-agent') || '',
  })

  setRefreshCookie(res, refreshToken)

  return { accessToken, refreshToken }
}

export async function rotateRefreshToken(rawToken, req, res) {
  if (!rawToken) {
    throw new ApiError(401, 'Refresh token missing. Please log in again.')
  }

  let payload
  try {
    payload = jwt.verify(rawToken, env.jwtRefreshSecret)
  } catch {
    clearRefreshCookie(res)
    throw new ApiError(401, 'Invalid or expired refresh token. Please log in again.')
  }

  const tokenHash = hashToken(rawToken)
  const stored = await RefreshToken.findOne({ tokenHash })

  if (!stored) {
    clearRefreshCookie(res)
    throw new ApiError(401, 'Refresh token not recognized. Please log in again.')
  }

  // Reuse detection: if a revoked token is presented again, revoke all tokens for this user
  if (stored.revokedAt) {
    await RefreshToken.updateMany(
      { user: stored.user, revokedAt: null },
      { $set: { revokedAt: new Date() } }
    )
    clearRefreshCookie(res)
    throw new ApiError(401, 'Session revoked for security. Please log in again.')
  }

  if (stored.expiresAt <= new Date()) {
    stored.revokedAt = new Date()
    await stored.save()
    clearRefreshCookie(res)
    throw new ApiError(401, 'Refresh token expired. Please log in again.')
  }

  const user = await User.findById(payload.sub)
  if (!user || !user.isActive) {
    stored.revokedAt = new Date()
    await stored.save()
    clearRefreshCookie(res)
    throw new ApiError(401, 'User account not found or deactivated.')
  }

  // Revoke old token before issuing a new pair
  stored.revokedAt = new Date()
  await stored.save()

  const { accessToken } = await issueTokenPair(user, req, res)
  return { accessToken, user }
}

export async function revokeRefreshToken(rawToken) {
  if (!rawToken) return
  const tokenHash = hashToken(rawToken)
  await RefreshToken.findOneAndUpdate(
    { tokenHash, revokedAt: null },
    { $set: { revokedAt: new Date() } }
  )
}

export async function revokeAllUserTokens(userId) {
  await RefreshToken.updateMany(
    { user: userId, revokedAt: null },
    { $set: { revokedAt: new Date() } }
  )
}

