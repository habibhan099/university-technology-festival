const express = require('express')
const { getFestival, config, advanceClock } = require('../controllers/festivalController')
const { authenticate, authorize } = require('../middleware/auth')

const features = require('../controllers/festivalFeaturesController')
const router = express.Router()

router.get('/', getFestival)
router.get('/venues', features.venues)
router.post('/venues', authenticate, authorize('Admin'), features.createVenue)
router.put('/venues/:id', authenticate, authorize('Admin'), features.updateVenue)
router.get('/reports', authenticate, authorize('Admin'), features.reports)
router.get('/audit', authenticate, authorize('Admin'), features.auditTrail)
router.put('/config', authenticate, authorize('Admin'), config)
router.put('/clock', authenticate, authorize('Admin'), advanceClock)

module.exports = router
