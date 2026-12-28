import { COOKIE_NAMES, ROLES } from '../constants/index.js'
import { User } from '../models/index.js'
import { ApiError } from '../utils/ApiError.js'
import { sendResponse } from '../utils/ApiResponse.js'
import { asyncHandler } from '../utils/asyncHandler.js'
import {
  clearRefreshCookie,
  issueTokenPair,
  revokeAllUserTokens,
  revokeRefreshToken,
  rotateRefreshToken,
} from '../services/tokenService.js'

function formatUser(user) {
  return {
    id: user._id,
    firstName: user.firstName,
    lastName: user.lastName,
    name: `${user.firstName} ${user.lastName}`.trim(),
    email: user.email,
    phone: user.phone,
    role: user.role,
    avatar: user.avatar,
    addresses: user.addresses,
    isVerified: user.isVerified,
    isActive: user.isActive,
    createdAt: user.createdAt,
  }
}

export const register = asyncHandler(async (req, res) => {
  const { firstName, lastName, email, password, phone } = req.body

  const existing = await User.findOne({ email })
  if (existing) {
    throw new ApiError(409, 'An account with this email already exists.')
  }

  // Always force customer role on public registration
  const user = await User.create({
    firstName,
    lastName,
    email,
    password,
    phone,
    role: ROLES.CUSTOMER,
  })

  const { accessToken } = await issueTokenPair(user, req, res)

  return sendResponse(res, 201, 'Account registered successfully', {
    accessToken,
    user: formatUser(user),
  })
})

export const login = asyncHandler(async (req, res) => {
  const { email, password } = req.body

  const user = await User.findOne({ email }).select('+password')
  if (!user) {
    throw new ApiError(401, 'Invalid email or password.')
  }
  if (!user.isActive) {
    throw new ApiError(403, 'Your account has been deactivated. Please contact support.')
  }

  const isMatch = await user.comparePassword(password)
  if (!isMatch) {
    throw new ApiError(401, 'Invalid email or password.')
  }

  const { accessToken } = await issueTokenPair(user, req, res)

  return sendResponse(res, 200, 'Logged in successfully', {
    accessToken,
    user: formatUser(user),
  })
})

export const logout = asyncHandler(async (req, res) => {
  const rawToken = req.cookies?.[COOKIE_NAMES.REFRESH_TOKEN]
  await revokeRefreshToken(rawToken)
  clearRefreshCookie(res)

  return sendResponse(res, 200, 'Logged out successfully', {})
})

export const refreshToken = asyncHandler(async (req, res) => {
  const rawToken = req.cookies?.[COOKIE_NAMES.REFRESH_TOKEN]
  const { accessToken, user } = await rotateRefreshToken(rawToken, req, res)

  return sendResponse(res, 200, 'Token refreshed successfully', {
    accessToken,
    user: formatUser(user),
  })
})

export const getMe = asyncHandler(async (req, res) => {
  return sendResponse(res, 200, 'Authenticated user fetched', {
    user: formatUser(req.user),
  })
})

export const changePassword = asyncHandler(async (req, res) => {
  const { currentPassword, newPassword } = req.body

  const user = await User.findById(req.user._id).select('+password')
  if (!user) {
    throw new ApiError(404, 'User not found.')
  }

  const isMatch = await user.comparePassword(currentPassword)
  if (!isMatch) {
    throw new ApiError(400, 'Current password is incorrect.')
  }

  user.password = newPassword
  await user.save()

  // Revoke previous refresh tokens and issue a fresh pair
  await revokeAllUserTokens(user._id)
  const { accessToken } = await issueTokenPair(user, req, res)

  return sendResponse(res, 200, 'Password updated successfully', {
    accessToken,
    user: formatUser(user),
  })
})

