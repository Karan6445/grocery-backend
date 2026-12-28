import { User } from '../models/index.js'
import { ApiError } from '../utils/ApiError.js'
import { sendResponse } from '../utils/ApiResponse.js'
import { asyncHandler } from '../utils/asyncHandler.js'

function serializeUser(user) {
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
    createdAt: user.createdAt,
  }
}

export const getProfile = asyncHandler(async (req, res) => {
  return sendResponse(res, 200, 'Profile fetched successfully', {
    user: serializeUser(req.user),
  })
})

export const updateProfile = asyncHandler(async (req, res) => {
  const { firstName, lastName, phone, avatar } = req.body
  const user = await User.findById(req.user._id)
  if (!user) throw new ApiError(404, 'User not found')

  if (firstName !== undefined) user.firstName = firstName
  if (lastName !== undefined) user.lastName = lastName
  if (phone !== undefined) user.phone = phone
  if (avatar !== undefined) user.avatar = avatar

  await user.save()

  return sendResponse(res, 200, 'Profile updated successfully', {
    user: serializeUser(user),
  })
})

export const getAddresses = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id).select('addresses')
  return sendResponse(res, 200, 'Addresses fetched successfully', {
    addresses: user?.addresses || [],
  })
})

export const addAddress = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id)
  if (!user) throw new ApiError(404, 'User not found')

  const data = { ...req.body }
  if (data.isDefault || user.addresses.length === 0) {
    user.addresses.forEach((addr) => {
      addr.isDefault = false
    })
    data.isDefault = true
  }

  user.addresses.push(data)
  await user.save()

  return sendResponse(res, 201, 'Address added successfully', {
    addresses: user.addresses,
    address: user.addresses[user.addresses.length - 1],
  })
})

export const updateAddress = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id)
  if (!user) throw new ApiError(404, 'User not found')

  const addr = user.addresses.id(req.params.id)
  if (!addr) throw new ApiError(404, 'Address not found')

  if (req.body.isDefault) {
    user.addresses.forEach((a) => {
      a.isDefault = false
    })
  }

  Object.assign(addr, req.body)
  await user.save()

  return sendResponse(res, 200, 'Address updated successfully', {
    addresses: user.addresses,
    address: addr,
  })
})

export const deleteAddress = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id)
  if (!user) throw new ApiError(404, 'User not found')

  const addr = user.addresses.id(req.params.id)
  if (!addr) throw new ApiError(404, 'Address not found')

  const wasDefault = addr.isDefault
  addr.deleteOne()

  if (wasDefault && user.addresses.length > 0) {
    user.addresses[0].isDefault = true
  }

  await user.save()

  return sendResponse(res, 200, 'Address deleted successfully', {
    addresses: user.addresses,
  })
})

