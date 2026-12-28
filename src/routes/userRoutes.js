import { Router } from 'express'
import { changePassword } from '../controllers/authController.js'
import {
  addAddress,
  deleteAddress,
  getAddresses,
  getProfile,
  updateAddress,
  updateProfile,
} from '../controllers/userController.js'
import { authenticate } from '../middleware/auth.js'
import { validate } from '../middleware/validate.js'
import { changePasswordSchema } from '../validators/authValidators.js'
import {
  addressSchema,
  updateAddressSchema,
  updateProfileSchema,
} from '../validators/userValidators.js'

const router = Router()

router.use(authenticate)

router.get('/profile', getProfile)
router.put('/profile', validate(updateProfileSchema), updateProfile)
router.put('/change-password', validate(changePasswordSchema), changePassword)

router.get('/addresses', getAddresses)
router.post('/addresses', validate(addressSchema), addAddress)
router.put('/addresses/:id', validate(updateAddressSchema), updateAddress)
router.delete('/addresses/:id', deleteAddress)

export default router

