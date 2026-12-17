const express = require('express')
const {
  listPublished,
  home,
  openEvents,
  mine,
  allEvents,
  getEvent,
  myRegistrations,
  registerForEvent,
  create,
  update,
  publish,
  unpublish,
} = require('../controllers/eventController')
const { authenticate, optionalAuthenticate, authorize } = require('../middleware/auth')

const router = express.Router()

router.get('/', listPublished)
router.get('/home', home)
router.get('/registrations/mine', authenticate, authorize('Participant'), myRegistrations)
router.get('/open', authenticate, authorize('Participant'), openEvents)
router.get('/mine', authenticate, authorize('Organizer'), mine)
router.get('/all', authenticate, authorize('Admin'), allEvents)
router.post('/', authenticate, authorize('Organizer'), create)
router.post('/:code/register', authenticate, authorize('Participant'), registerForEvent)
router.put('/:code/publish', authenticate, authorize('Organizer'), publish)
router.put('/:code/unpublish', authenticate, authorize('Organizer'), unpublish)
router.put('/:code', authenticate, authorize('Organizer'), update)
router.get('/:code', optionalAuthenticate, getEvent)

module.exports = router
