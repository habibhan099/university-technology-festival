const mongoose = require('mongoose')
const Event = require('../models/Event')
const Festival = require('../models/Festival')
const Registration = require('../models/Registration')
const Team = require('../models/Team')
const Invitation = require('../models/Invitation')
const Notification = require('../models/Notification')
const User = require('../models/User')
const { runTransaction } = require('../utils/transactions')
const {
  notify,
  confirmedCount,
  isOpen,
  settleEvent,
  settleOpenEvents,
  processClockClosings,
} = require('../services/registrationSettlement')

async function participantEntries(req, res) {
  const entries = await Registration.find({
    $or: [{ participantId: req.user._id }, { roster: req.user._id }],
  }).populate('eventId').populate('teamId').populate('roster', 'name email academicDivision').sort({ submittedAt: -1 })
  const confirmed = await Registration.countDocuments({
    roster: req.user._id,
    status: 'Confirmed',
  })
  return res.json({ entries, confirmedCount: confirmed, remainingAllowance: Math.max(0, 5 - confirmed) })
}

async function registerWorkshop(req, res) {
  try {
    const entry = await runTransaction(async (session) => {
      const event = await Event.findOne({ code: req.params.code }).session(session)
      if (!event || event.format !== 'Workshop') {
        const error = new Error('Workshop was not found.')
        error.statusCode = 404
        throw error
      }
      const festival = await Festival.findById('festival').session(session)
      if (!isOpen(event, festival.clock)) {
        const error = new Error('Registration is not open.')
        error.statusCode = 400
        throw error
      }
      const active = await Registration.exists({
        eventId: event._id,
        participantId: req.user._id,
        status: { $in: ['Confirmed', 'Waiting'] },
      }).session(session)
      if (active) {
        const error = new Error('An active entry already exists.')
        error.statusCode = 409
        throw error
      }

      const occupied = await Registration.countDocuments({ eventId: event._id, status: 'Confirmed' }).session(session)
      const allowanceUsed = await confirmedCount(req.user._id, session)
      let status = 'Waiting'
      if (occupied < event.capacity && allowanceUsed < 5) status = 'Confirmed'
      const [created] = await Registration.create([{
        eventId: event._id,
        participantId: req.user._id,
        roster: [req.user._id],
        type: 'Individual',
        status,
        submittedAt: new Date(),
        activeKey: `event:${event._id}:participant:${req.user._id}`,
        confirmedAt: status === 'Confirmed' ? new Date() : undefined,
        paymentStatus: 'NotRequired',
      }], { session })
      await Notification.create([{
        recipientId: req.user._id,
        eventId: event._id,
        entryId: created._id,
        action: status === 'Confirmed' ? 'Confirmed' : 'Waiting',
        message: `${event.code}: ${status === 'Confirmed' ? 'registration confirmed' : 'added to waiting list'}`,
        dedupeKey: `${req.user._id}:${event._id}:${created._id}:${status === 'Confirmed' ? 'Confirmed' : 'Waiting'}`,
      }], { session })
      return created
    })
    return res.status(201).json({ entry })
  } catch (error) {
    if (error.statusCode) return res.status(error.statusCode).json({ message: error.message })
    throw error
  }
}

async function createTeam(req, res) {
  const event = await Event.findOne({ code: req.params.code })
  if (!event || event.format !== 'Competition') return res.status(404).json({ message: 'Competition was not found.' })
  const festival = await Festival.findById('festival')
  if (!isOpen(event, festival.clock)) return res.status(400).json({ message: 'Registration is not open.' })
  const name = String(req.body.name || '').trim()
  if (!name) return res.status(400).json({ message: 'Team name is required.' })
  const existing = await Team.findOne({ eventId: event._id, memberIds: req.user._id })
  if (existing) return res.status(409).json({ message: 'Participant already belongs to a team for this competition.' })
  if (await Registration.exists({ eventId: event._id, roster: req.user._id, status: { $in: ['Confirmed', 'Waiting'] } })) {
    return res.status(409).json({ message: 'Participant has an active entry for this competition.' })
  }
  const team = await Team.create({ name, eventId: event._id, captainId: req.user._id, memberIds: [req.user._id] })
  return res.status(201).json({ team })
}

async function inviteMember(req, res) {
  const team = await Team.findById(req.params.teamId)
  if (!team) return res.status(404).json({ message: 'Team was not found.' })
  if (String(team.captainId) !== String(req.user._id)) return res.status(403).json({ message: 'Only the captain can invite members.' })
  const event = await Event.findById(team.eventId)
  const festival = await Festival.findById('festival')
  if (!isOpen(event, festival.clock) || team.status === 'Locked') return res.status(400).json({ message: 'Team membership is locked or registration is closed.' })
  const recipient = await User.findOne({ email: String(req.body.email || '').trim().toLowerCase(), role: 'Participant' })
  if (!recipient) return res.status(404).json({ message: 'Registered participant was not found.' })
  if (team.memberIds.some((id) => String(id) === String(recipient._id))) return res.status(409).json({ message: 'Participant is already a team member.' })
  if (await Invitation.exists({ eventId: event._id, teamId: team._id, recipientId: recipient._id, status: 'Pending' })) {
    return res.status(409).json({ message: 'A pending invitation already exists.' })
  }
  const invitation = await Invitation.create({ eventId: event._id, teamId: team._id, senderId: req.user._id, recipientId: recipient._id })
  await notify(recipient._id, event._id, null, 'Invitation', `Invitation to ${team.name} for ${event.code}`)
  return res.status(201).json({ invitation })
}

async function respondInvitation(req, res) {
  const invitation = await Invitation.findById(req.params.invitationId)
  if (!invitation) return res.status(404).json({ message: 'Invitation was not found.' })
  if (String(invitation.recipientId) !== String(req.user._id)) return res.status(403).json({ message: 'Only the recipient can respond.' })
  if (invitation.status !== 'Pending') return res.status(409).json({ message: 'Invitation is no longer pending.' })
  const event = await Event.findById(invitation.eventId)
  const festival = await Festival.findById('festival')
  if (!isOpen(event, festival.clock)) return res.status(400).json({ message: 'Registration is closed.' })
  const decision = req.body.accept === true ? 'Accepted' : 'Declined'
  const team = await Team.findById(invitation.teamId)
  if (decision === 'Accepted') {
    if (team.memberIds.length >= 5) return res.status(409).json({ message: 'Team is full.' })
    if (await Team.exists({ eventId: event._id, memberIds: req.user._id })) return res.status(409).json({ message: 'Participant belongs to another team.' })
    if (await Registration.exists({ eventId: event._id, roster: req.user._id, status: { $in: ['Confirmed', 'Waiting'] } })) {
      return res.status(409).json({ message: 'Participant has an active entry for this competition.' })
    }
    team.memberIds.push(req.user._id)
    await team.save()
    await Invitation.updateMany({ eventId: event._id, recipientId: req.user._id, status: 'Pending', _id: { $ne: invitation._id } }, { $set: { status: 'Expired' } })
  }
  invitation.status = decision
  await invitation.save()
  await notify(team.captainId, event._id, null, decision === 'Accepted' ? 'Invitation accepted' : 'Invitation declined', `${req.user.name} ${decision.toLowerCase()} invitation to ${team.name}`)
  return res.json({ invitation })
}

async function revokeInvitation(req, res) {
  const invitation = await Invitation.findById(req.params.invitationId)
  if (!invitation) return res.status(404).json({ message: 'Invitation was not found.' })
  const team = await Team.findById(invitation.teamId)
  if (String(team.captainId) !== String(req.user._id)) return res.status(403).json({ message: 'Only the captain can revoke invitations.' })
  if (invitation.status !== 'Pending') return res.status(409).json({ message: 'Invitation is no longer pending.' })
  invitation.status = 'Revoked'
  await invitation.save()
  await notify(invitation.recipientId, invitation.eventId, null, 'Invitation revoked', `Invitation to ${team.name} was revoked`)
  return res.json({ invitation })
}

async function submitTeam(req, res) {
  const team = await Team.findById(req.params.teamId)
  if (!team) return res.status(404).json({ message: 'Team was not found.' })
  if (String(team.captainId) !== String(req.user._id)) return res.status(403).json({ message: 'Only the captain can submit the team.' })
  const event = await Event.findById(team.eventId)
  const festival = await Festival.findById('festival')
  if (!isOpen(event, festival.clock)) return res.status(400).json({ message: 'Registration is not open.' })
  await settleEvent(event, festival.clock)
  if (team.memberIds.length < 3 || team.memberIds.length > 5) return res.status(400).json({ message: 'Teams must contain 3 to 5 accepted members.' })
  if (await Registration.exists({ teamId: team._id, status: { $in: ['Confirmed', 'Waiting'] } })) return res.status(409).json({ message: 'Team entry already exists.' })
  for (const memberId of team.memberIds) {
    const activeOverlap = await Registration.exists({
      eventId: event._id,
      roster: memberId,
      status: { $in: ['Confirmed', 'Waiting'] },
      teamId: { $ne: team._id },
    })
    if (activeOverlap) return res.status(409).json({ message: 'One or more team members have another active entry for this event.' })
  }

  const occupied = await Registration.countDocuments({ eventId: event._id, status: 'Confirmed' })
  const blocked = []
  for (const memberId of team.memberIds) {
    if (await confirmedCount(memberId) >= 5) blocked.push(memberId)
  }
  let status = 'Waiting'
  if (occupied < event.capacity && blocked.length === 0) status = 'Confirmed'
  const entry = await Registration.create({
    eventId: event._id,
    teamId: team._id,
    roster: team.memberIds,
    originalCaptainId: team.captainId,
    type: 'Team',
    status,
    submittedAt: new Date(),
    activeKey: `event:${event._id}:team:${team._id}`,
    confirmedAt: status === 'Confirmed' ? new Date() : undefined,
    paymentStatus: 'NotRequired',
  })
  team.status = 'Locked'
  await team.save()
  const outstandingInvitations = await Invitation.find({ teamId: team._id, status: 'Pending' })
  if (outstandingInvitations.length) {
    await Invitation.updateMany(
      { _id: { $in: outstandingInvitations.map((invitation) => invitation._id) } },
      { $set: { status: 'Expired' } },
    )
    for (const invitation of outstandingInvitations) {
      await notify(invitation.recipientId, event._id, entry._id, 'Invitation expired', `${event.code}: invitation to ${team.name} expired after team entry submission`)
    }
  }
  for (const memberId of team.memberIds) {
    await notify(memberId, event._id, entry._id, status === 'Confirmed' ? 'Confirmed' : 'Waiting', `${event.code}: team ${team.name} ${status === 'Confirmed' ? 'confirmed' : 'placed on waiting list'}`)
  }
  return res.status(201).json({ entry, blocked })
}

async function withdrawEntry(req, res) {
  const entry = await Registration.findById(req.params.entryId)
  if (!entry) return res.status(404).json({ message: 'Entry was not found.' })
  const event = await Event.findById(entry.eventId)
  const festival = await Festival.findById('festival')
  if (!isOpen(event, festival.clock)) return res.status(400).json({ message: 'Registration is closed.' })
  const isCaptain = entry.type === 'Team' && String(entry.originalCaptainId) === String(req.user._id)
  const isEntrant = entry.type === 'Individual' && String(entry.participantId) === String(req.user._id)
  const isOwner = String(event.ownerId) === String(req.user._id)
  if (!isCaptain && !isEntrant && !isOwner && req.user.role !== 'Admin') return res.status(403).json({ message: 'Not authorized to withdraw this entry.' })
  if (isOwner && req.user.role !== 'Admin' && !String(req.body.reason || '').trim()) return res.status(400).json({ message: 'A withdrawal reason is required.' })
  if (entry.status === 'Withdrawn') return res.status(409).json({ message: 'Entry has already been withdrawn.' })
  const reason = String(req.body.reason || '').trim()
  entry.status = 'Withdrawn'
  entry.activeKey = undefined
  entry.withdrawnAt = new Date()
  entry.withdrawalReason = reason
  entry.withdrawnBy = req.user._id
  await entry.save()
  if (entry.teamId) await Team.findByIdAndUpdate(entry.teamId, { status: 'Open' })
  const recipients = entry.roster?.length ? entry.roster : [entry.participantId]
  for (const memberId of recipients) {
    if (memberId) await notify(memberId, event._id, entry._id, 'Withdrawn', `${event.code}: entry withdrawn${reason ? ` - ${reason}` : ''}`)
  }
  await settleOpenEvents(festival.clock)
  return res.json({ entry })
}

async function notifications(req, res) {
  const items = await Notification.find({ recipientId: req.user._id }).populate('eventId', 'code title').sort({ createdAt: -1 }).limit(100)
  const unreadCount = await Notification.countDocuments({ recipientId: req.user._id, read: false })
  return res.json({ items, unreadCount })
}

async function markNotificationRead(req, res) {
  await Notification.updateOne({ _id: req.params.notificationId, recipientId: req.user._id }, { $set: { read: true } })
  return res.json({ ok: true })
}

async function myInvitations(req, res) {
  const invitations = await Invitation.find({ recipientId: req.user._id })
    .populate('eventId', 'code title')
    .populate('teamId', 'name')
    .populate('senderId', 'name email')
    .sort({ createdAt: -1 })
  return res.json({ invitations })
}

async function myTeams(req, res) {
  const teams = await Team.find({ memberIds: req.user._id })
    .populate('eventId', 'code title format')
    .populate('captainId', 'name email')
    .populate('memberIds', 'name email academicDivision')
    .sort({ createdAt: -1 })
  const sent = await Invitation.find({ senderId: req.user._id })
    .populate('eventId', 'code title')
    .populate('teamId', 'name')
    .populate('recipientId', 'name email')
    .sort({ createdAt: -1 })
  return res.json({ teams, sent })
}

async function teamDetails(req, res) {
  const team = await Team.findById(req.params.teamId)
    .populate('captainId', 'name email academicDivision')
    .populate('memberIds', 'name email academicDivision')
  if (!team) return res.status(404).json({ message: 'Team was not found.' })
  const event = await Event.findById(team.eventId).select('code title format ownerId')
  const isMember = team.memberIds.some((member) => String(member._id) === String(req.user._id))
  if (!isMember && String(event.ownerId) !== String(req.user._id) && req.user.role !== 'Admin') {
    return res.status(403).json({ message: 'Not authorized to inspect this team.' })
  }
  const invitations = await Invitation.find({ teamId: team._id })
    .populate('senderId', 'name email')
    .populate('recipientId', 'name email')
    .sort({ createdAt: -1 })
  return res.json({ team, event, invitations })
}

async function leaveTeam(req, res) {
  const team = await Team.findById(req.params.teamId)
  if (!team) return res.status(404).json({ message: 'Team was not found.' })
  const event = await Event.findById(team.eventId)
  const festival = await Festival.findById('festival')
  if (!isOpen(event, festival.clock) || team.status !== 'Open') return res.status(400).json({ message: 'Roster changes are locked.' })
  if (!team.memberIds.some((id) => String(id) === String(req.user._id))) return res.status(403).json({ message: 'Participant is not a team member.' })
  if (String(team.captainId) === String(req.user._id) && team.memberIds.length > 1) {
    return res.status(400).json({ message: 'Captain must transfer leadership before leaving.' })
  }
  team.memberIds = team.memberIds.filter((id) => String(id) !== String(req.user._id))
  await team.save()
  return res.json({ team })
}

async function transferCaptain(req, res) {
  const team = await Team.findById(req.params.teamId)
  if (!team) return res.status(404).json({ message: 'Team was not found.' })
  if (String(team.captainId) !== String(req.user._id)) return res.status(403).json({ message: 'Only the captain can transfer leadership.' })
  const event = await Event.findById(team.eventId)
  const festival = await Festival.findById('festival')
  if (!isOpen(event, festival.clock) || team.status !== 'Open') return res.status(400).json({ message: 'Roster changes are locked.' })
  const nextCaptain = team.memberIds.find((id) => String(id) === String(req.body.memberId))
  if (!nextCaptain) return res.status(400).json({ message: 'New captain must be an accepted team member.' })
  team.captainId = nextCaptain
  await team.save()
  return res.json({ team })
}

async function ownerEventRegistrations(req, res) {
  const event = await Event.findOne({ code: req.params.code })
  if (!event) return res.status(404).json({ message: 'Event was not found.' })
  if (String(event.ownerId) !== String(req.user._id) && req.user.role !== 'Admin') {
    return res.status(403).json({ message: 'Not authorized to inspect this event.' })
  }
  const entries = await Registration.find({ eventId: event._id })
    .populate('participantId', 'name email academicDivision university')
    .populate('roster', 'name email academicDivision university')
    .populate('teamId', 'name captainId')
    .populate('originalCaptainId', 'name email academicDivision')
    .sort({ submittedAt: 1 })
  const waiting = entries.filter((entry) => entry.status === 'Waiting')
  const blocked = []
  for (const entry of waiting) {
    const blockingMembers = []
    for (const memberId of entry.roster || []) {
      if (await confirmedCount(memberId) >= 5) blockingMembers.push(memberId)
    }
    if (blockingMembers.length) blocked.push({ entryId: entry._id, memberIds: blockingMembers })
  }
  const occupied = entries.filter((entry) => entry.status === 'Confirmed').length
  return res.json({
    event: { code: event.code, title: event.title, capacity: event.capacity, occupied, vacancies: Math.max(0, event.capacity - occupied), queueSize: waiting.length },
    entries,
    waiting,
    blocked,
  })
}

module.exports = {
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
}
