const express = require('express')
const {
  listPublished,
  home,
  openEvents,
  mine,
  allEvents,
  getEvent,
  myRegistrations,
  create,
  update,
  publish,
  unpublish,
} = require('../controllers/eventController')
const { authenticate, optionalAuthenticate, authorize } = require('../middleware/auth')

const features = require('../controllers/festivalFeaturesController')
const { registerWorkshop } = require('../controllers/registrationController')
const router = express.Router()

router.get('/', listPublished)
router.get('/:code/allocation', authenticate, authorize('Organizer','Admin'), features.currentAllocation)
router.put('/:code/allocation', authenticate, authorize('Organizer','Admin'), features.allocate)
router.post('/:code/cancel', authenticate, authorize('Admin'), features.cancelEvent)
router.post('/:code/attendance/open', authenticate, authorize('Organizer','Admin'), features.openAttendance)
router.get('/:code/results', optionalAuthenticate, features.publicResults)
router.post('/:code/judges', authenticate, authorize('Organizer','Admin'), features.assignJudges)
router.post('/:code/results/publish', authenticate, authorize('Organizer','Admin'), features.publishResults)
router.post('/:code/appeals', authenticate, authorize('Participant'), features.submitAppeal)
router.get('/:code/judge-progress', authenticate, authorize('Judge'), features.myEvaluationProgress)
router.get('/home', home)
router.get('/judged', authenticate, authorize('Judge'), features.judgeEvents)
router.get('/registrations/mine', authenticate, authorize('Participant'), myRegistrations)
router.get('/open', authenticate, authorize('Participant'), openEvents)
router.get('/mine', authenticate, authorize('Organizer'), mine)
router.get('/all', authenticate, authorize('Admin'), allEvents)
router.post('/', authenticate, authorize('Organizer'), create)
router.post('/:code/register', authenticate, authorize('Participant'), registerWorkshop)
router.put('/:code/publish', authenticate, authorize('Organizer'), publish)
router.put('/:code/unpublish', authenticate, authorize('Organizer'), unpublish)
router.put('/:code', authenticate, authorize('Organizer'), update)
router.get('/:code', optionalAuthenticate, getEvent)

module.exports = router
