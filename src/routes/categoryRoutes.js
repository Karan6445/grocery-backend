import { Router } from 'express'
import {
  createCategory,
  deleteCategory,
  getCategories,
  getCategoryById,
  updateCategory,
} from '../controllers/categoryController.js'
import { authenticate, authorize } from '../middleware/auth.js'
import { validate } from '../middleware/validate.js'
import { ROLES } from '../constants/index.js'
import {
  createCategorySchema,
  updateCategorySchema,
} from '../validators/catalogValidators.js'

const router = Router()

router.get('/', getCategories)
router.get('/:id', getCategoryById)
router.post('/', authenticate, authorize(ROLES.ADMIN), validate(createCategorySchema), createCategory)
router.put('/:id', authenticate, authorize(ROLES.ADMIN), validate(updateCategorySchema), updateCategory)
router.delete('/:id', authenticate, authorize(ROLES.ADMIN), deleteCategory)

export default router

