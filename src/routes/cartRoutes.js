import { Router } from 'express'
import {
  addToCart,
  clearCart,
  getCart,
  removeFromCart,
  updateCartItem,
} from '../controllers/cartController.js'
import { authenticate } from '../middleware/auth.js'
import { validate } from '../middleware/validate.js'
import {
  addToCartSchema,
  updateCartItemSchema,
} from '../validators/cartValidators.js'

const router = Router()

router.use(authenticate)

router.get('/', getCart)
router.post('/add', validate(addToCartSchema), addToCart)
router.put('/update/:productId', validate(updateCartItemSchema), updateCartItem)
router.delete('/remove/:productId', removeFromCart)
router.delete('/clear', clearCart)

export default router

