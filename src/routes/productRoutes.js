import { Router } from 'express'
import {
  createOrUpdateReview,
  createProduct,
  deleteProduct,
  getProductById,
  getProductReviews,
  getProducts,
  updateProduct,
} from '../controllers/productController.js'
import { authenticate, authorize } from '../middleware/auth.js'
import { validate } from '../middleware/validate.js'
import { ROLES } from '../constants/index.js'
import {
  createProductSchema,
  createReviewSchema,
  updateProductSchema,
} from '../validators/catalogValidators.js'

const router = Router()

router.get('/', getProducts)
router.get('/:id', getProductById)
router.get('/:id/reviews', getProductReviews)
router.post('/:id/reviews', authenticate, validate(createReviewSchema), createOrUpdateReview)

router.post('/', authenticate, authorize(ROLES.ADMIN), validate(createProductSchema), createProduct)
router.put('/:id', authenticate, authorize(ROLES.ADMIN), validate(updateProductSchema), updateProduct)
router.delete('/:id', authenticate, authorize(ROLES.ADMIN), deleteProduct)

export default router

