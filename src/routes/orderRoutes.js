import { Router } from 'express'
import {
  cancelOrder,
  createOrder,
  getMyOrders,
  getOrderById,
} from '../controllers/orderController.js'
import { authenticate } from '../middleware/auth.js'
import { validate } from '../middleware/validate.js'
import { createOrderSchema } from '../validators/orderValidators.js'

const router = Router()

router.use(authenticate)

router.post('/', validate(createOrderSchema), createOrder)
router.get('/my-orders', getMyOrders)
router.get('/:id', getOrderById)
router.put('/:id/cancel', cancelOrder)

export default router

