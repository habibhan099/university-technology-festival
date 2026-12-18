const express = require('express')
const { register, signIn, me, logout, adminRegistrationStatus } = require('../controllers/authController')
const { authenticate } = require('../middleware/auth')
const loginRateLimiter = require('../middleware/loginRateLimiter')

const router = express.Router()

router.post('/register', register)
router.post('/sign-in', loginRateLimiter.middleware, signIn)
router.get('/admin-registration-status', adminRegistrationStatus)
router.get('/me', authenticate, me)
router.post('/logout', authenticate, logout)

module.exports = router
