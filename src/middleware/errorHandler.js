import { env } from '../config/env.js'

export function errorHandler(err, req, res, next) {
  let statusCode = err.statusCode || 500
  let message = err.message || 'Internal server error'
  let errors = Array.isArray(err.errors) ? err.errors : []

  // Mongoose invalid ObjectId
  if (err.name === 'CastError') {
    statusCode = 400
    message = `Invalid ${err.path}: ${err.value}`
  }

  // Mongoose duplicate key error
  if (err.code === 11000) {
    statusCode = 409
    const fields = Object.keys(err.keyValue || {})
    message = fields.length
      ? `Duplicate value for ${fields.join(', ')}`
      : 'Resource already exists'
    errors = fields.map((field) => ({
      field,
      message: `${field} must be unique`,
    }))
  }

  // Mongoose validation error
  if (err.name === 'ValidationError' && err.errors) {
    statusCode = 422
    message = 'Validation failed'
    errors = Object.values(err.errors).map((e) => ({
      field: e.path,
      message: e.message,
    }))
  }

  // JWT errors
  if (err.name === 'JsonWebTokenError') {
    statusCode = 401
    message = 'Invalid authentication token'
  }
  if (err.name === 'TokenExpiredError') {
    statusCode = 401
    message = 'Authentication token expired'
  }

  // CORS origin rejection
  if (err.message === 'Origin not allowed by CORS') {
    statusCode = 403
  }

  // Hide unexpected error details in production
  if (statusCode === 500 && env.isProd) {
    message = 'Internal server error'
  }

  if (!env.isProd && statusCode >= 500) {
    console.error('[ERROR]', err)
  }

  return res.status(statusCode).json({
    success: false,
    message,
    errors,
    ...(env.isProd ? {} : { stack: statusCode >= 500 ? err.stack : undefined }),
  })
}

