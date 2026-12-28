import { Router } from 'express'
import { z } from 'zod'
import {
  getAdminAnalytics,
  getAdminDashboard,
  getAdminProducts,
  getAdminUsers,
} from '../controllers/adminController.js'
import {
  deleteAdminMessage,
  getAdminMessages,
  updateAdminMessageStatus,
} from '../controllers/contactController.js'
import { getAdminOrders, updateOrderStatus } from '../controllers/orderController.js'
import { ROLES } from '../constants/index.js'
import { authenticate, authorize } from '../middleware/auth.js'
import { validate } from '../middleware/validate.js'
import { updateOrderStatusSchema } from '../validators/orderValidators.js'

const updateMessageSchema = z.object({
  status: z.enum(['New', 'Read', 'Resolved']).optional(),
  adminNote: z.string().trim().max(500).optional(),
})

const router = Router()

router.use(authenticate, authorize(ROLES.ADMIN))

router.get('/dashboard', getAdminDashboard)
router.get('/products', getAdminProducts)
router.get('/users', getAdminUsers)
router.get('/orders', getAdminOrders)
router.put('/orders/:id/status', validate(updateOrderStatusSchema), updateOrderStatus)
router.get('/analytics', getAdminAnalytics)

router.get('/messages', getAdminMessages)
router.put('/messages/:id', validate(updateMessageSchema), updateAdminMessageStatus)
router.delete('/messages/:id', deleteAdminMessage)

export default router

