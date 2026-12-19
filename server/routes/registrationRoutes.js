const express = require('express')
const { authenticate, authorize } = require('../middleware/auth')
const {
  participantEntries,
  registerWorkshop,
  createTeam,
  inviteMember,
  respondInvitation,
  revokeInvitation,
  submitTeam,
  notifications,
  markNotificationRead,
  teamDetails,
  leaveTeam,
  transferCaptain,
  ownerEventRegistrations,
  myInvitations,
  myTeams,
} = require('../controllers/registrationController')

const features = require('../controllers/festivalFeaturesController')
const router = express.Router()

router.get('/mine', authenticate, authorize('Participant'), participantEntries)
router.get('/entries/:entryId/statement', authenticate, features.statement)
router.get('/admin-statement', authenticate, authorize('Admin'), features.adminStatement)
router.get('/entries/:entryId/admin-statement', authenticate, authorize('Admin'), features.adminStatement)
router.post('/entries/:entryId/payments', authenticate, authorize('Participant'), features.submitPayment)
router.get('/payments/pending', authenticate, authorize('Admin'), features.pendingPayments)
router.post('/payments/:paymentId/decision', authenticate, authorize('Admin'), features.decidePayment)
router.post('/entries/:entryId/withdraw', authenticate, features.withdraw)
router.post('/entries/:entryId/refunds', authenticate, authorize('Admin'), features.refundInstallment)
router.get('/events/:eventId/attendance', authenticate, features.attendance)
router.put('/attendance/:attendanceId/member', authenticate, features.recordAttendance)
router.post('/attendance/:attendanceId/finalize', authenticate, features.finalizeAttendance)
router.post('/events/:eventId/entries/:entryId/evaluations', authenticate, authorize('Judge'), features.saveEvaluation)
router.get('/appeals/pending', authenticate, authorize('Admin'), features.pendingAppeals)
router.post('/appeals/:appealId/decision', authenticate, authorize('Admin'), features.decideAppeal)
router.post('/workshops/:code/register', authenticate, authorize('Participant'), registerWorkshop)
router.post('/competitions/:code/teams', authenticate, authorize('Participant'), createTeam)
router.post('/teams/:teamId/invitations', authenticate, authorize('Participant'), inviteMember)
router.post('/invitations/:invitationId/respond', authenticate, authorize('Participant'), respondInvitation)
router.post('/invitations/:invitationId/revoke', authenticate, authorize('Participant'), revokeInvitation)
router.post('/teams/:teamId/submit', authenticate, authorize('Participant'), submitTeam)
router.get('/notifications', authenticate, notifications)
router.get('/invitations/mine', authenticate, authorize('Participant'), myInvitations)
router.get('/teams/mine', authenticate, authorize('Participant'), myTeams)
router.put('/notifications/:notificationId/read', authenticate, markNotificationRead)
router.get('/teams/:teamId', authenticate, teamDetails)
router.post('/teams/:teamId/leave', authenticate, authorize('Participant'), leaveTeam)
router.post('/teams/:teamId/transfer-captain', authenticate, authorize('Participant'), transferCaptain)
router.get('/events/:code/registrations', authenticate, ownerEventRegistrations)

module.exports = router
