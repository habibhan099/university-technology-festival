const express = require('express')
const { getFestival, config, advanceClock } = require('../controllers/festivalController')
const { authenticate, authorize } = require('../middleware/auth')

const router = express.Router()

router.get('/', getFestival)
router.put('/config', authenticate, authorize('Admin'), config)
router.put('/clock', authenticate, authorize('Admin'), advanceClock)

module.exports = router
