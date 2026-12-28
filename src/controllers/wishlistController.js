import mongoose from 'mongoose'
import { Product, Wishlist, getEffectivePrice } from '../models/index.js'
import { ApiError } from '../utils/ApiError.js'
import { sendResponse } from '../utils/ApiResponse.js'
import { asyncHandler } from '../utils/asyncHandler.js'

async function getOrCreateWishlist(userId) {
  let wishlist = await Wishlist.findOne({ user: userId })
  if (!wishlist) {
    wishlist = await Wishlist.create({ user: userId, products: [] })
  }
  return wishlist
}

async function resolveProduct(idOrSlug) {
  const query = mongoose.Types.ObjectId.isValid(idOrSlug)
    ? { _id: idOrSlug }
    : { slug: String(idOrSlug).toLowerCase() }
  return Product.findOne(query)
}

function serializeWishlistItems(products = []) {
  return products
    .filter((p) => p && p.isActive)
    .map((p) => ({
      id: p._id.toString(),
      productId: p._id.toString(),
      slug: p.slug,
      name: p.name,
      brand: p.brand,
      category: p.category?.slug || '',
      unit: p.unit,
      price: getEffectivePrice(p),
      originalPrice: p.price,
      rating: p.rating,
      numReviews: p.numReviews,
      stock: p.stock,
      badge: p.badge,
      image: p.images?.[0] || '',
    }))
}

async function respondWithWishlist(res, statusCode, message, wishlist) {
  await wishlist.populate({
    path: 'products',
    populate: { path: 'category', select: 'name slug' },
  })
  const items = serializeWishlistItems(wishlist.products)
  return sendResponse(res, statusCode, message, { items, count: items.length })
}

export const getWishlist = asyncHandler(async (req, res) => {
  const wishlist = await getOrCreateWishlist(req.user._id)
  return respondWithWishlist(res, 200, 'Wishlist fetched successfully', wishlist)
})

export const addToWishlist = asyncHandler(async (req, res) => {
  const product = await resolveProduct(req.params.productId)
  if (!product || !product.isActive) {
    throw new ApiError(404, 'Product not found or unavailable')
  }

  // $addToSet guarantees no duplicate product ObjectIds
  const wishlist = await Wishlist.findOneAndUpdate(
    { user: req.user._id },
    { $addToSet: { products: product._id } },
    { new: true, upsert: true }
  )

  return respondWithWishlist(res, 200, 'Product saved to wishlist', wishlist)
})

export const removeFromWishlist = asyncHandler(async (req, res) => {
  const product = await resolveProduct(req.params.productId)
  const targetId = product ? product._id : req.params.productId

  const wishlist = await getOrCreateWishlist(req.user._id)
  wishlist.products = wishlist.products.filter(
    (id) => id.toString() !== targetId.toString()
  )
  await wishlist.save()

  return respondWithWishlist(res, 200, 'Product removed from wishlist', wishlist)
})

export const clearWishlist = asyncHandler(async (req, res) => {
  const wishlist = await getOrCreateWishlist(req.user._id)
  wishlist.products = []
  await wishlist.save()

  return respondWithWishlist(res, 200, 'Wishlist cleared successfully', wishlist)
})

