import jwt from 'jsonwebtoken'
import { env } from '../config/env.js'
import { User } from '../models/index.js'
import { ApiError } from '../utils/ApiError.js'
import { asyncHandler } from '../utils/asyncHandler.js'

export const authenticate = asyncHandler(async (req, res, next) => {
  const authHeader = req.headers.authorization || ''
  if (!authHeader.startsWith('Bearer ')) {
    throw new ApiError(401, 'Authentication required. Please log in.')
  }

  const token = authHeader.slice(7).trim()
  if (!token) {
    throw new ApiError(401, 'Authentication token missing.')
  }

  const payload = jwt.verify(token, env.jwtAccessSecret)
  const user = await User.findById(payload.sub)

  if (!user || !user.isActive) {
    throw new ApiError(401, 'Account not found or deactivated.')
  }

  req.user = user
  next()
})

export function authorize(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return next(new ApiError(401, 'Authentication required.'))
    }
    if (!allowedRoles.includes(req.user.role)) {
      return next(
        new ApiError(403, 'You do not have permission to perform this action.')
      )
    }
    next()
  }
}

