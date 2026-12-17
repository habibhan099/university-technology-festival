const express = require('express')
const { createUser, updateProfile, listUsers, totals } = require('../controllers/userController')
const { authenticate, authorize } = require('../middleware/auth')

const router = express.Router()

router.put('/profile', authenticate, authorize('Participant'), updateProfile)
router.get('/totals', authenticate, authorize('Admin'), totals)
router.post('/', authenticate, authorize('Admin'), createUser)
router.get('/', authenticate, authorize('Admin'), listUsers)

module.exports = router
