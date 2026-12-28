import mongoose from 'mongoose'
import { Cart, Product, getEffectivePrice } from '../models/index.js'
import { buildCartSummary } from '../services/pricingService.js'
import { ApiError } from '../utils/ApiError.js'
import { sendResponse } from '../utils/ApiResponse.js'
import { asyncHandler } from '../utils/asyncHandler.js'

async function getOrCreateCart(userId) {
  let cart = await Cart.findOne({ user: userId })
  if (!cart) {
    cart = await Cart.create({ user: userId, items: [], subtotal: 0 })
  }
  return cart
}

async function resolveProduct(idOrSlug) {
  const query = mongoose.Types.ObjectId.isValid(idOrSlug)
    ? { _id: idOrSlug }
    : { slug: String(idOrSlug).toLowerCase() }
  return Product.findOne(query)
}

async function populateAndRespond(res, statusCode, message, cart) {
  await cart.populate({
    path: 'items.product',
    populate: { path: 'category', select: 'name slug' },
  })
  const summary = await buildCartSummary(cart)
  // Keep persisted subtotal in sync with live MongoDB prices
  if (cart.subtotal !== summary.subtotal) {
    cart.subtotal = summary.subtotal
    await cart.save()
  }
  return sendResponse(res, statusCode, message, { cart: summary })
}

export const getCart = asyncHandler(async (req, res) => {
  const cart = await getOrCreateCart(req.user._id)
  return populateAndRespond(res, 200, 'Cart fetched successfully', cart)
})

export const addToCart = asyncHandler(async (req, res) => {
  const { productId, quantity } = req.body

  const product = await resolveProduct(productId)
  if (!product || !product.isActive) {
    throw new ApiError(404, 'Product not found or unavailable')
  }
  if (product.stock < 1) {
    throw new ApiError(400, `${product.name} is currently out of stock`)
  }

  const cart = await getOrCreateCart(req.user._id)
  const existing = cart.items.find(
    (item) => item.product.toString() === product._id.toString()
  )

  const newQty = (existing ? existing.quantity : 0) + quantity
  if (newQty > product.stock) {
    throw new ApiError(
      400,
      `Only ${product.stock} unit(s) of ${product.name} available in stock`
    )
  }
  if (newQty > 20) {
    throw new ApiError(400, 'Maximum 20 units allowed per item')
  }

  // Always compute price from MongoDB — ignore any client-sent price
  const livePrice = getEffectivePrice(product)
  if (existing) {
    existing.quantity = newQty
    existing.price = livePrice
  } else {
    cart.items.push({
      product: product._id,
      quantity: newQty,
      price: livePrice,
    })
  }

  await cart.save()
  return populateAndRespond(res, 200, 'Product added to cart', cart)
})

export const updateCartItem = asyncHandler(async (req, res) => {
  const { quantity } = req.body
  const product = await resolveProduct(req.params.productId)
  if (!product) {
    throw new ApiError(404, 'Product not found')
  }

  const cart = await getOrCreateCart(req.user._id)
  const idx = cart.items.findIndex(
    (item) => item.product.toString() === product._id.toString()
  )

  if (idx === -1) {
    throw new ApiError(404, 'Item not found in cart')
  }

  if (quantity <= 0) {
    cart.items.splice(idx, 1)
  } else {
    if (!product.isActive) {
      throw new ApiError(400, 'Product is no longer available')
    }
    if (quantity > product.stock) {
      throw new ApiError(
        400,
        `Only ${product.stock} unit(s) of ${product.name} available in stock`
      )
    }
    cart.items[idx].quantity = quantity
    cart.items[idx].price = getEffectivePrice(product)
  }

  await cart.save()
  return populateAndRespond(res, 200, 'Cart updated successfully', cart)
})

export const removeFromCart = asyncHandler(async (req, res) => {
  const product = await resolveProduct(req.params.productId)
  const targetId = product ? product._id.toString() : req.params.productId

  const cart = await getOrCreateCart(req.user._id)
  cart.items = cart.items.filter((item) => item.product.toString() !== targetId)
  if (cart.items.length === 0) {
    cart.couponCode = null
  }
  await cart.save()

  return populateAndRespond(res, 200, 'Item removed from cart', cart)
})

export const clearCart = asyncHandler(async (req, res) => {
  const cart = await getOrCreateCart(req.user._id)
  cart.items = []
  cart.couponCode = null
  cart.subtotal = 0
  await cart.save()

  return populateAndRespond(res, 200, 'Cart cleared successfully', cart)
})

