import mongoose from 'mongoose'
import { Category, Product, Review } from '../models/index.js'
import { ApiError } from '../utils/ApiError.js'
import { sendResponse } from '../utils/ApiResponse.js'
import { asyncHandler } from '../utils/asyncHandler.js'

const toSlug = (str = '') =>
  str
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')

function serializeProduct(doc) {
  const obj = typeof doc.toObject === 'function' ? doc.toObject() : doc
  const effectivePrice =
    typeof obj.discountPrice === 'number' && obj.discountPrice < obj.price
      ? obj.discountPrice
      : obj.price

  return {
    ...obj,
    id: obj._id?.toString?.() || obj.id,
    effectivePrice,
    originalPrice: obj.price,
    sellingPrice: effectivePrice,
    image: obj.images?.[0] || '',
    categorySlug: obj.category?.slug || undefined,
    categoryName: obj.category?.name || undefined,
  }
}

async function resolveCategoryId(catInput) {
  if (!catInput) return null
  if (mongoose.Types.ObjectId.isValid(catInput)) {
    const found = await Category.findById(catInput)
    return found ? found._id : null
  }
  const found = await Category.findOne({ slug: String(catInput).toLowerCase() })
  return found ? found._id : null
}

function findProductQuery(idOrSlug) {
  if (mongoose.Types.ObjectId.isValid(idOrSlug)) {
    return { _id: idOrSlug }
  }
  return { slug: String(idOrSlug).toLowerCase() }
}

export const getProducts = asyncHandler(async (req, res) => {
  const {
    q,
    search,
    category,
    minPrice,
    maxPrice,
    minRating,
    dealType,
    featured,
    bestSeller,
    inStock,
    includeInactive,
    sort = 'featured',
    page = '1',
    limit = '24',
  } = req.query

  const filter = {}
  if (includeInactive !== 'true') {
    filter.isActive = true
  }

  const keyword = (search || q || '').trim()
  if (keyword) {
    const safe = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    filter.$or = [
      { name: { $regex: safe, $options: 'i' } },
      { brand: { $regex: safe, $options: 'i' } },
      { badge: { $regex: safe, $options: 'i' } },
      { description: { $regex: safe, $options: 'i' } },
    ]
  }

  if (category && category !== 'all') {
    const catId = await resolveCategoryId(category)
    if (!catId) {
      return sendResponse(res, 200, 'Products fetched successfully', {
        products: [],
        pagination: { page: 1, limit: Number(limit) || 24, total: 0, pages: 0 },
      })
    }
    filter.category = catId
  }

  // Price filter checks effective selling price (discountPrice if set, else price)
  const priceConditions = []
  if (minPrice !== undefined && minPrice !== '') {
    const min = Number(minPrice)
    if (!Number.isNaN(min)) {
      priceConditions.push({
        $expr: { $gte: [{ $ifNull: ['$discountPrice', '$price'] }, min] },
      })
    }
  }
  if (maxPrice !== undefined && maxPrice !== '') {
    const max = Number(maxPrice)
    if (!Number.isNaN(max)) {
      priceConditions.push({
        $expr: { $lte: [{ $ifNull: ['$discountPrice', '$price'] }, max] },
      })
    }
  }
  if (priceConditions.length) {
    filter.$and = [...(filter.$and || []), ...priceConditions]
  }

  if (minRating !== undefined && minRating !== '') {
    const mr = Number(minRating)
    if (!Number.isNaN(mr) && mr > 0) {
      filter.rating = { $gte: mr }
    }
  }

  if (dealType) {
    filter.dealType = dealType === 'any' ? { $ne: null } : dealType
  }
  if (featured === 'true') filter.isFeatured = true
  if (bestSeller === 'true') filter.isBestSeller = true
  if (inStock === 'true') filter.stock = { $gt: 0 }

  let sortObj = { isFeatured: -1, createdAt: -1 }
  switch (sort) {
    case 'popular':
      sortObj = { numReviews: -1, rating: -1 }
      break
    case 'rating':
      sortObj = { rating: -1, numReviews: -1 }
      break
    case 'price-asc':
      sortObj = { discountPrice: 1, price: 1 }
      break
    case 'price-desc':
      sortObj = { discountPrice: -1, price: -1 }
      break
    case 'newest':
      sortObj = { createdAt: -1 }
      break
    default:
      sortObj = { isFeatured: -1, numReviews: -1 }
  }

  const pageNum = Math.max(1, parseInt(page, 10) || 1)
  const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 24))
  const skip = (pageNum - 1) * limitNum

  const [docs, total] = await Promise.all([
    Product.find(filter)
      .populate('category', 'name slug icon')
      .sort(sortObj)
      .skip(skip)
      .limit(limitNum),
    Product.countDocuments(filter),
  ])

  let serialized = docs.map(serializeProduct)

  // Ensure exact sorting for discount% or effective price when discountPrice is null on some rows
  if (sort === 'price-asc') {
    serialized.sort((a, b) => a.effectivePrice - b.effectivePrice)
  } else if (sort === 'price-desc') {
    serialized.sort((a, b) => b.effectivePrice - a.effectivePrice)
  } else if (sort === 'discount') {
    serialized.sort(
      (a, b) =>
        (b.price - b.effectivePrice) / (b.price || 1) -
        (a.price - a.effectivePrice) / (a.price || 1)
    )
  }

  return sendResponse(res, 200, 'Products fetched successfully', {
    products: serialized,
    pagination: {
      page: pageNum,
      limit: limitNum,
      total,
      pages: Math.ceil(total / limitNum),
    },
  })
})

export const getProductById = asyncHandler(async (req, res) => {
  const product = await Product.findOne(findProductQuery(req.params.id)).populate(
    'category',
    'name slug description icon'
  )

  if (!product) {
    throw new ApiError(404, 'Product not found')
  }

  const reviews = await Review.find({ product: product._id })
    .populate('user', 'firstName lastName avatar')
    .sort({ createdAt: -1 })
    .limit(20)

  return sendResponse(res, 200, 'Product fetched successfully', {
    product: serializeProduct(product),
    reviews,
  })
})

export const createProduct = asyncHandler(async (req, res) => {
  const data = { ...req.body }
  const categoryId = await resolveCategoryId(data.category)
  if (!categoryId) {
    throw new ApiError(400, 'Invalid category ID or slug')
  }
  data.category = categoryId
  data.slug = data.slug || toSlug(data.name)

  if (typeof data.discountPrice === 'number' && data.discountPrice > data.price) {
    throw new ApiError(400, 'Discount price cannot exceed regular MRP price')
  }

  const existing = await Product.findOne({ slug: data.slug })
  if (existing) {
    throw new ApiError(409, 'A product with this slug already exists')
  }

  const product = await Product.create(data)
  await product.populate('category', 'name slug icon')

  return sendResponse(res, 201, 'Product created successfully', {
    product: serializeProduct(product),
  })
})

export const updateProduct = asyncHandler(async (req, res) => {
  const product = await Product.findOne(findProductQuery(req.params.id))
  if (!product) {
    throw new ApiError(404, 'Product not found')
  }

  const updates = { ...req.body }
  if (updates.category) {
    const categoryId = await resolveCategoryId(updates.category)
    if (!categoryId) {
      throw new ApiError(400, 'Invalid category ID or slug')
    }
    updates.category = categoryId
  }

  const nextPrice = updates.price ?? product.price
  const nextDiscount =
    updates.discountPrice !== undefined ? updates.discountPrice : product.discountPrice
  if (typeof nextDiscount === 'number' && nextDiscount > nextPrice) {
    throw new ApiError(400, 'Discount price cannot exceed regular MRP price')
  }

  Object.assign(product, updates)
  await product.save()
  await product.populate('category', 'name slug icon')

  return sendResponse(res, 200, 'Product updated successfully', {
    product: serializeProduct(product),
  })
})

export const deleteProduct = asyncHandler(async (req, res) => {
  const product = await Product.findOne(findProductQuery(req.params.id))
  if (!product) {
    throw new ApiError(404, 'Product not found')
  }

  await Review.deleteMany({ product: product._id })
  await product.deleteOne()

  return sendResponse(res, 200, 'Product deleted successfully', { id: product._id })
})

export const getProductReviews = asyncHandler(async (req, res) => {
  const product = await Product.findOne(findProductQuery(req.params.id))
  if (!product) {
    throw new ApiError(404, 'Product not found')
  }

  const reviews = await Review.find({ product: product._id })
    .populate('user', 'firstName lastName avatar')
    .sort({ createdAt: -1 })

  return sendResponse(res, 200, 'Reviews fetched successfully', {
    reviews,
    rating: product.rating,
    numReviews: product.numReviews,
  })
})

export const createOrUpdateReview = asyncHandler(async (req, res) => {
  const product = await Product.findOne(findProductQuery(req.params.id))
  if (!product) {
    throw new ApiError(404, 'Product not found')
  }

  const { rating, comment } = req.body

  const review = await Review.findOneAndUpdate(
    { user: req.user._id, product: product._id },
    { $set: { rating, comment } },
    { new: true, upsert: true, setDefaultsOnInsert: true }
  )

  const stats = await Review.aggregate([
    { $match: { product: product._id } },
    {
      $group: {
        _id: '$product',
        avgRating: { $avg: '$rating' },
        count: { $sum: 1 },
      },
    },
  ])

  if (stats.length) {
    product.rating = Number(stats[0].avgRating.toFixed(1))
    product.numReviews = stats[0].count
    await product.save()
  }

  await review.populate('user', 'firstName lastName avatar')

  return sendResponse(res, 201, 'Review saved successfully', {
    review,
    rating: product.rating,
    numReviews: product.numReviews,
  })
})

