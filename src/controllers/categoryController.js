import mongoose from 'mongoose'
import { Category, Product } from '../models/index.js'
import { ApiError } from '../utils/ApiError.js'
import { sendResponse } from '../utils/ApiResponse.js'
import { asyncHandler } from '../utils/asyncHandler.js'

const toSlug = (str = '') =>
  str
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')

function findCategoryQuery(idOrSlug) {
  if (mongoose.Types.ObjectId.isValid(idOrSlug)) {
    return { _id: idOrSlug }
  }
  return { slug: String(idOrSlug).toLowerCase() }
}

export const getCategories = asyncHandler(async (req, res) => {
  const includeInactive = req.query.includeInactive === 'true'
  const match = includeInactive ? {} : { isActive: true }

  const categories = await Category.aggregate([
    { $match: match },
    {
      $lookup: {
        from: 'products',
        let: { catId: '$_id' },
        pipeline: [
          {
            $match: {
              $expr: {
                $and: [{ $eq: ['$category', '$$catId'] }, { $eq: ['$isActive', true] }],
              },
            },
          },
          { $count: 'count' },
        ],
        as: 'productStats',
      },
    },
    {
      $addFields: {
        productCount: {
          $ifNull: [{ $arrayElemAt: ['$productStats.count', 0] }, 0],
        },
      },
    },
    { $project: { productStats: 0, __v: 0 } },
    { $sort: { name: 1 } },
  ])

  return sendResponse(res, 200, 'Categories fetched successfully', {
    categories,
    total: categories.length,
  })
})

export const getCategoryById = asyncHandler(async (req, res) => {
  const category = await Category.findOne(findCategoryQuery(req.params.id))
  if (!category) {
    throw new ApiError(404, 'Category not found')
  }

  const productCount = await Product.countDocuments({
    category: category._id,
    isActive: true,
  })

  return sendResponse(res, 200, 'Category fetched successfully', {
    category: { ...category.toObject(), productCount },
  })
})

export const createCategory = asyncHandler(async (req, res) => {
  const data = { ...req.body }
  data.slug = data.slug || toSlug(data.name)

  const existing = await Category.findOne({
    $or: [{ slug: data.slug }, { name: data.name }],
  })
  if (existing) {
    throw new ApiError(409, 'Category with this name or slug already exists')
  }

  const category = await Category.create(data)
  return sendResponse(res, 201, 'Category created successfully', { category })
})

export const updateCategory = asyncHandler(async (req, res) => {
  const category = await Category.findOne(findCategoryQuery(req.params.id))
  if (!category) {
    throw new ApiError(404, 'Category not found')
  }

  const updates = { ...req.body }
  if (updates.name && !updates.slug) {
    updates.slug = toSlug(updates.name)
  }

  Object.assign(category, updates)
  await category.save()

  return sendResponse(res, 200, 'Category updated successfully', { category })
})

export const deleteCategory = asyncHandler(async (req, res) => {
  const category = await Category.findOne(findCategoryQuery(req.params.id))
  if (!category) {
    throw new ApiError(404, 'Category not found')
  }

  const linkedProducts = await Product.countDocuments({ category: category._id })
  if (linkedProducts > 0) {
    throw new ApiError(
      400,
      `Cannot delete category with ${linkedProducts} linked product(s). Reassign or deactivate them first.`
    )
  }

  await category.deleteOne()
  return sendResponse(res, 200, 'Category deleted successfully', { id: category._id })
})

