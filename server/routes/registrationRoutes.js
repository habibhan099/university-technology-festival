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
  withdrawEntry,
  notifications,
  markNotificationRead,
  teamDetails,
  leaveTeam,
  transferCaptain,
  ownerEventRegistrations,
  myInvitations,
  myTeams,
} = require('../controllers/registrationController')

const router = express.Router()

router.get('/mine', authenticate, authorize('Participant'), participantEntries)
router.post('/workshops/:code/register', authenticate, authorize('Participant'), registerWorkshop)
router.post('/competitions/:code/teams', authenticate, authorize('Participant'), createTeam)
router.post('/teams/:teamId/invitations', authenticate, authorize('Participant'), inviteMember)
router.post('/invitations/:invitationId/respond', authenticate, authorize('Participant'), respondInvitation)
router.post('/invitations/:invitationId/revoke', authenticate, authorize('Participant'), revokeInvitation)
router.post('/teams/:teamId/submit', authenticate, authorize('Participant'), submitTeam)
router.post('/entries/:entryId/withdraw', authenticate, withdrawEntry)
router.get('/notifications', authenticate, notifications)
router.get('/invitations/mine', authenticate, authorize('Participant'), myInvitations)
router.get('/teams/mine', authenticate, authorize('Participant'), myTeams)
router.put('/notifications/:notificationId/read', authenticate, markNotificationRead)
router.get('/teams/:teamId', authenticate, teamDetails)
router.post('/teams/:teamId/leave', authenticate, authorize('Participant'), leaveTeam)
router.post('/teams/:teamId/transfer-captain', authenticate, authorize('Participant'), transferCaptain)
router.get('/events/:code/registrations', authenticate, ownerEventRegistrations)

module.exports = router
