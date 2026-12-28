import { ORDER_STATUS, ROLES } from '../constants/index.js'
import { Order, Product, User } from '../models/index.js'
import { sendResponse } from '../utils/ApiResponse.js'
import { asyncHandler } from '../utils/asyncHandler.js'

const MONTH_LABELS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
]

function buildLastSixMonthsBuckets(rows = []) {
  const map = new Map()
  for (const r of rows) {
    map.set(`${r._id.year}-${r._id.month}`, r)
  }

  const buckets = []
  const now = new Date()
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1)
    const key = `${d.getFullYear()}-${d.getMonth() + 1}`
    const row = map.get(key)
    buckets.push({
      month: MONTH_LABELS[d.getMonth()],
      year: d.getFullYear(),
      revenue: row?.revenue || 0,
      orders: row?.orders || 0,
    })
  }
  return buckets
}

export const getAdminDashboard = asyncHandler(async (req, res) => {
  const sixMonthsAgo = new Date()
  sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 5)
  sixMonthsAgo.setDate(1)
  sixMonthsAgo.setHours(0, 0, 0, 0)

  const [
    revenueAgg,
    statusCountsAgg,
    totalCustomers,
    totalProducts,
    lowStockProducts,
    recentOrders,
    bestSellingAgg,
    monthlyAgg,
  ] = await Promise.all([
    Order.aggregate([
      { $match: { orderStatus: { $ne: ORDER_STATUS.CANCELLED } } },
      {
        $group: {
          _id: null,
          totalRevenue: { $sum: '$totalAmount' },
          totalOrders: { $sum: 1 },
        },
      },
    ]),
    Order.aggregate([
      { $group: { _id: '$orderStatus', count: { $sum: 1 } } },
    ]),
    User.countDocuments({ role: ROLES.CUSTOMER }),
    Product.countDocuments(),
    Product.countDocuments({ stock: { $lte: 10 }, isActive: true }),
    Order.find()
      .populate('user', 'firstName lastName email')
      .sort({ createdAt: -1 })
      .limit(8),
    Order.aggregate([
      { $match: { orderStatus: { $ne: ORDER_STATUS.CANCELLED } } },
      { $unwind: '$items' },
      {
        $group: {
          _id: '$items.product',
          name: { $first: '$items.name' },
          image: { $first: '$items.image' },
          unitsSold: { $sum: '$items.quantity' },
          revenue: { $sum: { $multiply: ['$items.price', '$items.quantity'] } },
        },
      },
      { $sort: { unitsSold: -1 } },
      { $limit: 5 },
    ]),
    Order.aggregate([
      {
        $match: {
          orderStatus: { $ne: ORDER_STATUS.CANCELLED },
          createdAt: { $gte: sixMonthsAgo },
        },
      },
      {
        $group: {
          _id: {
            year: { $year: '$createdAt' },
            month: { $month: '$createdAt' },
          },
          revenue: { $sum: '$totalAmount' },
          orders: { $sum: 1 },
        },
      },
    ]),
  ])

  const statusMap = Object.fromEntries(statusCountsAgg.map((s) => [s._id, s.count]))
  const totalRevenue = revenueAgg[0]?.totalRevenue || 0
  const totalOrders = Object.values(statusMap).reduce((sum, n) => sum + n, 0)
  const pendingOrders =
    (statusMap[ORDER_STATUS.PENDING] || 0) +
    (statusMap[ORDER_STATUS.CONFIRMED] || 0) +
    (statusMap[ORDER_STATUS.PACKED] || 0) +
    (statusMap[ORDER_STATUS.OUT_FOR_DELIVERY] || 0)
  const completedOrders = statusMap[ORDER_STATUS.DELIVERED] || 0

  return sendResponse(res, 200, 'Admin dashboard fetched successfully', {
    kpis: {
      totalRevenue,
      totalOrders,
      totalCustomers,
      totalProducts,
      pendingOrders,
      completedOrders,
      cancelledOrders: statusMap[ORDER_STATUS.CANCELLED] || 0,
      lowStockProducts,
    },
    recentOrders,
    bestSellingProducts: bestSellingAgg,
    monthlyRevenue: buildLastSixMonthsBuckets(monthlyAgg),
  })
})

export const getAdminProducts = asyncHandler(async (req, res) => {
  const { q, lowStock, page = '1', limit = '25' } = req.query
  const filter = {}
  if (q && String(q).trim()) {
    const safe = String(q).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    filter.$or = [
      { name: { $regex: safe, $options: 'i' } },
      { brand: { $regex: safe, $options: 'i' } },
    ]
  }
  if (lowStock === 'true') {
    filter.stock = { $lte: 10 }
  }

  const pageNum = Math.max(1, parseInt(page, 10) || 1)
  const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 25))
  const skip = (pageNum - 1) * limitNum

  const [products, total] = await Promise.all([
    Product.find(filter)
      .populate('category', 'name slug')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limitNum),
    Product.countDocuments(filter),
  ])

  return sendResponse(res, 200, 'Admin products fetched successfully', {
    products,
    pagination: {
      page: pageNum,
      limit: limitNum,
      total,
      pages: Math.ceil(total / limitNum),
    },
  })
})

export const getAdminUsers = asyncHandler(async (req, res) => {
  const { page = '1', limit = '25' } = req.query
  const pageNum = Math.max(1, parseInt(page, 10) || 1)
  const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 25))
  const skip = (pageNum - 1) * limitNum

  const [users, total] = await Promise.all([
    User.find()
      .select('-password -__v')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limitNum),
    User.countDocuments(),
  ])

  return sendResponse(res, 200, 'Admin users fetched successfully', {
    users,
    pagination: {
      page: pageNum,
      limit: limitNum,
      total,
      pages: Math.ceil(total / limitNum),
    },
  })
})

export const getAdminAnalytics = asyncHandler(async (req, res) => {
  const sixMonthsAgo = new Date()
  sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 5)
  sixMonthsAgo.setDate(1)
  sixMonthsAgo.setHours(0, 0, 0, 0)

  const [monthlyAgg, ordersByStatus, categoryRevenueAgg] = await Promise.all([
    Order.aggregate([
      {
        $match: {
          orderStatus: { $ne: ORDER_STATUS.CANCELLED },
          createdAt: { $gte: sixMonthsAgo },
        },
      },
      {
        $group: {
          _id: {
            year: { $year: '$createdAt' },
            month: { $month: '$createdAt' },
          },
          revenue: { $sum: '$totalAmount' },
          orders: { $sum: 1 },
        },
      },
    ]),
    Order.aggregate([
      { $group: { _id: '$orderStatus', count: { $sum: 1 } } },
      { $project: { status: '$_id', count: 1, _id: 0 } },
    ]),
    Order.aggregate([
      { $match: { orderStatus: { $ne: ORDER_STATUS.CANCELLED } } },
      { $unwind: '$items' },
      {
        $lookup: {
          from: 'products',
          localField: 'items.product',
          foreignField: '_id',
          as: 'prod',
        },
      },
      { $unwind: { path: '$prod', preserveNullAndEmptyArrays: true } },
      {
        $lookup: {
          from: 'categories',
          localField: 'prod.category',
          foreignField: '_id',
          as: 'cat',
        },
      },
      { $unwind: { path: '$cat', preserveNullAndEmptyArrays: true } },
      {
        $group: {
          _id: { $ifNull: ['$cat.name', 'Uncategorized'] },
          revenue: { $sum: { $multiply: ['$items.price', '$items.quantity'] } },
          units: { $sum: '$items.quantity' },
        },
      },
      { $project: { category: '$_id', revenue: 1, units: 1, _id: 0 } },
      { $sort: { revenue: -1 } },
    ]),
  ])

  return sendResponse(res, 200, 'Admin analytics fetched successfully', {
    monthlyRevenue: buildLastSixMonthsBuckets(monthlyAgg),
    ordersByStatus,
    revenueByCategory: categoryRevenueAgg,
  })
})

