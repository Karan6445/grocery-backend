import { ContactMessage } from '../models/index.js'
import { ApiError } from '../utils/ApiError.js'
import { sendResponse } from '../utils/ApiResponse.js'
import { asyncHandler } from '../utils/asyncHandler.js'

export const submitContactMessage = asyncHandler(async (req, res) => {
  const { name, email, subject, message } = req.body

  const doc = await ContactMessage.create({
    name,
    email,
    subject: subject || 'General Inquiry',
    message,
    user: req.user?._id || null,
    status: 'New',
  })

  return sendResponse(res, 201, 'Message received! Our support team will get back to you soon.', {
    message: {
      id: doc._id,
      name: doc.name,
      email: doc.email,
      subject: doc.subject,
      status: doc.status,
      createdAt: doc.createdAt,
    },
  })
})

export const getAdminMessages = asyncHandler(async (req, res) => {
  const { status, page = '1', limit = '25' } = req.query
  const filter = {}
  if (status && status !== 'all') {
    filter.status = status
  }

  const pageNum = Math.max(1, parseInt(page, 10) || 1)
  const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 25))
  const skip = (pageNum - 1) * limitNum

  const [messages, total, unreadCount] = await Promise.all([
    ContactMessage.find(filter)
      .populate('user', 'firstName lastName email')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limitNum),
    ContactMessage.countDocuments(filter),
    ContactMessage.countDocuments({ status: 'New' }),
  ])

  return sendResponse(res, 200, 'Contact messages fetched successfully', {
    messages,
    unreadCount,
    pagination: {
      page: pageNum,
      limit: limitNum,
      total,
      pages: Math.ceil(total / limitNum),
    },
  })
})

export const updateAdminMessageStatus = asyncHandler(async (req, res) => {
  const doc = await ContactMessage.findById(req.params.id)
  if (!doc) {
    throw new ApiError(404, 'Message not found')
  }

  if (req.body.status !== undefined) doc.status = req.body.status
  if (req.body.adminNote !== undefined) doc.adminNote = req.body.adminNote

  await doc.save()

  return sendResponse(res, 200, 'Message updated successfully', { message: doc })
})

export const deleteAdminMessage = asyncHandler(async (req, res) => {
  const doc = await ContactMessage.findByIdAndDelete(req.params.id)
  if (!doc) {
    throw new ApiError(404, 'Message not found')
  }

  return sendResponse(res, 200, 'Message deleted successfully', { id: doc._id })
})

