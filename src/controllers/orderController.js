import crypto from 'node:crypto'
import mongoose from 'mongoose'
import {
  ORDER_STATUS,
  PAYMENT_METHODS,
  PAYMENT_STATUS,
  ROLES,
} from '../constants/index.js'
import { Cart, Coupon, Order, Product, getEffectivePrice } from '../models/index.js'
import {
  calculateDeliveryCharge,
  validateAndCalculateCoupon,
} from '../services/pricingService.js'
import { ApiError } from '../utils/ApiError.js'
import { sendResponse } from '../utils/ApiResponse.js'
import { asyncHandler } from '../utils/asyncHandler.js'

function generateOrderNumber() {
  const now = new Date()
  const yy = now.getFullYear().toString().slice(-2)
  const mm = String(now.getMonth() + 1).padStart(2, '0')
  const rand = crypto.randomInt(100000, 999999)
  return `FM${yy}${mm}-${rand}`
}

function findOrderQuery(idOrNumber) {
  if (mongoose.Types.ObjectId.isValid(idOrNumber)) {
    return { _id: idOrNumber }
  }
  return { orderNumber: String(idOrNumber).toUpperCase() }
}

const CANCELLABLE_STATUSES = [
  ORDER_STATUS.PENDING,
  ORDER_STATUS.CONFIRMED,
  ORDER_STATUS.PACKED,
]

export const createOrder = asyncHandler(async (req, res) => {
  const { shippingAddress, deliverySlot, couponCode, items: requestedItems } = req.body
  const idempotencyKey =
    req.get('Idempotency-Key')?.trim() || req.body.idempotencyKey?.trim() || undefined

  // Prevent duplicate order submissions when client supplies an idempotency key
  if (idempotencyKey) {
    const existingOrder = await Order.findOne({
      user: req.user._id,
      idempotencyKey,
    })
    if (existingOrder) {
      return sendResponse(res, 200, 'Order already placed', { order: existingOrder })
    }
  }

  const session = await mongoose.startSession()
  let createdOrder = null

  try {
    await session.withTransaction(async () => {
      // Load user's cart from MongoDB (primary source of truth)
      const cart = await Cart.findOne({ user: req.user._id }).session(session)

      let lineInputs = []
      if (cart && cart.items.length > 0) {
        lineInputs = cart.items.map((item) => ({
          productId: item.product,
          quantity: item.quantity,
        }))
      } else if (Array.isArray(requestedItems) && requestedItems.length > 0) {
        lineInputs = requestedItems
      } else {
        throw new ApiError(400, 'Your cart is empty. Add products before placing an order.')
      }

      const orderItems = []
      let subtotal = 0

      // Validate stock & atomically decrement stock inside transaction
      for (const entry of lineInputs) {
        const query = mongoose.Types.ObjectId.isValid(entry.productId)
          ? { _id: entry.productId, isActive: true, stock: { $gte: entry.quantity } }
          : { slug: String(entry.productId).toLowerCase(), isActive: true, stock: { $gte: entry.quantity } }

        const updatedProduct = await Product.findOneAndUpdate(
          query,
          { $inc: { stock: -entry.quantity } },
          { new: true, session }
        )

        if (!updatedProduct) {
          const check = await Product.findOne(
            mongoose.Types.ObjectId.isValid(entry.productId)
              ? { _id: entry.productId }
              : { slug: String(entry.productId).toLowerCase() }
          ).session(session)

          if (!check || !check.isActive) {
            throw new ApiError(404, 'One or more products are no longer available.')
          }
          throw new ApiError(
            400,
            `Insufficient stock for ${check.name}. Only ${check.stock} left.`
          )
        }

        const unitPrice = getEffectivePrice(updatedProduct)
        subtotal += unitPrice * entry.quantity

        orderItems.push({
          product: updatedProduct._id,
          name: updatedProduct.name,
          slug: updatedProduct.slug,
          image: updatedProduct.images?.[0] || '',
          unit: updatedProduct.unit,
          price: unitPrice,
          quantity: entry.quantity,
        })
      }

      // Coupon validation & atomic usage increment
      const effectiveCouponCode = couponCode ?? cart?.couponCode ?? null
      let discount = 0
      let appliedCouponCode = null

      if (effectiveCouponCode) {
        const { coupon, discount: computedDiscount } = await validateAndCalculateCoupon(
          effectiveCouponCode,
          subtotal,
          { throwOnInvalid: true }
        )
        const updatedCoupon = await Coupon.findOneAndUpdate(
          {
            _id: coupon._id,
            $or: [{ usageLimit: null }, { $expr: { $lt: ['$usedCount', '$usageLimit'] } }],
          },
          { $inc: { usedCount: 1 } },
          { new: true, session }
        )
        if (!updatedCoupon) {
          throw new ApiError(400, `Coupon "${coupon.code}" usage limit has been reached.`)
        }
        discount = computedDiscount
        appliedCouponCode = coupon.code
      }

      const deliveryCharge = calculateDeliveryCharge(subtotal)
      const totalAmount = Math.max(0, subtotal - discount + deliveryCharge)

      const [order] = await Order.create(
        [
          {
            orderNumber: generateOrderNumber(),
            user: req.user._id,
            items: orderItems,
            shippingAddress: {
              ...shippingAddress,
              email: shippingAddress.email || req.user.email,
            },
            subtotal,
            discount,
            deliveryCharge,
            totalAmount,
            couponCode: appliedCouponCode,
            paymentMethod: PAYMENT_METHODS.COD,
            paymentStatus: PAYMENT_STATUS.PENDING,
            orderStatus: ORDER_STATUS.PENDING,
            deliverySlot,
            ...(idempotencyKey ? { idempotencyKey } : {}),
          },
        ],
        { session }
      )

      createdOrder = order

      // Clear cart inside transaction
      if (cart) {
        cart.items = []
        cart.couponCode = null
        cart.subtotal = 0
        await cart.save({ session })
      }
    })
  } finally {
    await session.endSession()
  }

  return sendResponse(res, 201, 'Order placed successfully', { order: createdOrder })
})

export const getMyOrders = asyncHandler(async (req, res) => {
  const orders = await Order.find({ user: req.user._id }).sort({ createdAt: -1 })
  return sendResponse(res, 200, 'Orders fetched successfully', {
    orders,
    total: orders.length,
  })
})

export const getOrderById = asyncHandler(async (req, res) => {
  const order = await Order.findOne(findOrderQuery(req.params.id)).populate(
    'user',
    'firstName lastName email phone'
  )
  if (!order) {
    throw new ApiError(404, 'Order not found')
  }

  const isOwner = order.user?._id?.toString() === req.user._id.toString()
  if (!isOwner && req.user.role !== ROLES.ADMIN) {
    throw new ApiError(403, 'You do not have permission to view this order')
  }

  return sendResponse(res, 200, 'Order fetched successfully', { order })
})

export const cancelOrder = asyncHandler(async (req, res) => {
  const session = await mongoose.startSession()
  let cancelledOrder = null

  try {
    await session.withTransaction(async () => {
      const order = await Order.findOne(findOrderQuery(req.params.id)).session(session)
      if (!order) {
        throw new ApiError(404, 'Order not found')
      }

      const isOwner = order.user.toString() === req.user._id.toString()
      if (!isOwner && req.user.role !== ROLES.ADMIN) {
        throw new ApiError(403, 'You do not have permission to cancel this order')
      }

      if (!CANCELLABLE_STATUSES.includes(order.orderStatus)) {
        throw new ApiError(
          400,
          `Order cannot be cancelled once it is "${order.orderStatus}"`
        )
      }

      // Restore product stock atomically
      for (const item of order.items) {
        await Product.updateOne(
          { _id: item.product },
          { $inc: { stock: item.quantity } },
          { session }
        )
      }

      if (order.couponCode) {
        await Coupon.updateOne(
          { code: order.couponCode, usedCount: { $gt: 0 } },
          { $inc: { usedCount: -1 } },
          { session }
        )
      }

      order.orderStatus = ORDER_STATUS.CANCELLED
      order.cancelledAt = new Date()
      await order.save({ session })
      cancelledOrder = order
    })
  } finally {
    await session.endSession()
  }

  return sendResponse(res, 200, 'Order cancelled and stock restored', {
    order: cancelledOrder,
  })
})

export const getAdminOrders = asyncHandler(async (req, res) => {
  const { status, page = '1', limit = '20' } = req.query
  const filter = {}
  if (status && status !== 'all') {
    filter.orderStatus = status
  }

  const pageNum = Math.max(1, parseInt(page, 10) || 1)
  const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 20))
  const skip = (pageNum - 1) * limitNum

  const [orders, total] = await Promise.all([
    Order.find(filter)
      .populate('user', 'firstName lastName email phone')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limitNum),
    Order.countDocuments(filter),
  ])

  return sendResponse(res, 200, 'Admin orders fetched successfully', {
    orders,
    pagination: {
      page: pageNum,
      limit: limitNum,
      total,
      pages: Math.ceil(total / limitNum),
    },
  })
})

export const updateOrderStatus = asyncHandler(async (req, res) => {
  const { orderStatus } = req.body

  const session = await mongoose.startSession()
  let updatedOrder = null

  try {
    await session.withTransaction(async () => {
      const order = await Order.findOne(findOrderQuery(req.params.id)).session(session)
      if (!order) {
        throw new ApiError(404, 'Order not found')
      }

      const previousStatus = order.orderStatus
      if (previousStatus === ORDER_STATUS.CANCELLED && orderStatus !== ORDER_STATUS.CANCELLED) {
        throw new ApiError(400, 'Cannot reopen a cancelled order')
      }

      if (orderStatus === ORDER_STATUS.CANCELLED && previousStatus !== ORDER_STATUS.CANCELLED) {
        for (const item of order.items) {
          await Product.updateOne(
            { _id: item.product },
            { $inc: { stock: item.quantity } },
            { session }
          )
        }
        order.cancelledAt = new Date()
      }

      if (orderStatus === ORDER_STATUS.DELIVERED) {
        order.deliveredAt = new Date()
        if (order.paymentMethod === PAYMENT_METHODS.COD) {
          order.paymentStatus = PAYMENT_STATUS.PAID
        }
      }

      order.orderStatus = orderStatus
      await order.save({ session })
      updatedOrder = order
    })
  } finally {
    await session.endSession()
  }

  return sendResponse(res, 200, 'Order status updated successfully', {
    order: updatedOrder,
  })
})

