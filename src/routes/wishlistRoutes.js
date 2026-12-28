import { Router } from 'express'
import {
  addToWishlist,
  clearWishlist,
  getWishlist,
  removeFromWishlist,
} from '../controllers/wishlistController.js'
import { authenticate } from '../middleware/auth.js'

const router = Router()

router.use(authenticate)

router.get('/', getWishlist)
router.post('/add/:productId', addToWishlist)
router.delete('/remove/:productId', removeFromWishlist)
router.delete('/clear', clearWishlist)

export default router

