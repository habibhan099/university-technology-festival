const mongoose = require('mongoose')
const Event = require('../models/Event')
const Festival = require('../models/Festival')
const Registration = require('../models/Registration')
const Team = require('../models/Team')
const Invitation = require('../models/Invitation')
const Notification = require('../models/Notification')
const User = require('../models/User')
const ParticipantAllowance = require('../models/ParticipantAllowance')
const EntryMember = require('../models/EntryMember')
const TeamMembership = require('../models/TeamMembership')
const WaitSequence = require('../models/WaitSequence')
const { createNotice } = require('../utils/notices')
const { rankClaims } = require('../services/registrationSettlement')
const { runTransaction } = require('../utils/transactions')
const { invoiceFor } = require('../utils/invoice')
const { memberScheduleConflict } = require('../utils/memberScheduleConflict')
const {
  notify,
  confirmedCount,
  isOpen,
  settleOpenEvents,
  settleEvent,
  processClockClosings,
} = require('../services/registrationSettlement')

async function participantEntries(req, res) {
  const entries = await Registration.find({
    $or: [{ participantId: req.user._id }, { roster: req.user._id }],
  }).populate({ path: 'eventId', populate: { path: 'venueId', select: 'code name' } }).populate('teamId').populate('roster', 'name email academicDivision').sort({ submittedAt: -1 })
  const confirmed = await Registration.countDocuments({
    $or: [{ roster: req.user._id }, { participantId: req.user._id }],
    status: 'Confirmed',
  })
  const history = await Promise.all(entries.map(async (entry) => {
    const event = await Event.findById(entry.eventId?._id || entry.eventId).select('code').lean()
    const captainId = entry.captainAtSubmissionSnapshot?.userId || entry.captainAtSubmission || entry.originalCaptainId
    const captain = captainId ? await User.findById(captainId).select('name').lean() : null
    const rosterIds = entry.roster?.length ? entry.roster : (entry.participantId ? [entry.participantId] : [])
    const roster = entry.rosterAtSubmission?.length
      ? entry.rosterAtSubmission
      : await Promise.all(rosterIds.map(async (userId) => {
          const user = await User.findById(userId).select('name').lean()
          return { userId, name: user?.name || '' }
        }))
    return {
      entryId: entry._id,
      eventCode: event?.code || '',
      rosterAtSubmission: roster,
      captainAtSubmission: entry.captainAtSubmissionSnapshot || {
        userId: captainId,
        name: captain?.name || '',
      },
      submittedAt: entry.submittedAt,
      confirmedAt: entry.confirmedAt || null,
      status: entry.status,
    }
  }))
  const confirmedSessions = entries.filter(e => e.status === 'Confirmed' && e.eventId?.venueId).sort((a,b) => (a.eventId.festivalDay||99)-(b.eventId.festivalDay||99) || String(a.eventId.sessionStart||'').localeCompare(String(b.eventId.sessionStart||'')))
  const unscheduledEntries = entries.filter(e => e.status === 'Confirmed' && !e.eventId?.venueId)
  const waitingEntries = entries.filter(e => ['Waiting','Claiming'].includes(e.status))
  return res.json({ entries, history, confirmedSessions, waitingEntries, unscheduledEntries, confirmedCount: confirmed, remainingAllowance: Math.max(0, 5 - confirmed) })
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
      if (!event.published || event.cancelledAt || !isOpen(event, festival.clock)) {
        const error = new Error('Registration is not open.')
        error.statusCode = 400
        throw error
      }
      const active = await Registration.exists({
        eventId: event._id,
        $or: [{ participantId: req.user._id }, { roster: req.user._id }],
        status: { $in: ['Confirmed', 'Waiting', 'Claiming'] },
      }).session(session)
      if (active) {
        const error = new Error('An active entry already exists.')
        error.statusCode = 409
        throw error
      }

      const occupied = await Registration.countDocuments({ eventId: event._id, status: 'Confirmed' }).session(session)
      await Event.updateOne({ _id: event._id }, { $set: { registeredCount: occupied } }, { session })

      let allowance = await ParticipantAllowance.findOne({ userId: req.user._id }).session(session)
      if (!allowance) {
        const derived = await Registration.countDocuments({ status: 'Confirmed', $or: [{ roster: req.user._id }, { participantId: req.user._id }] }).session(session)
        allowance = await ParticipantAllowance.findOneAndUpdate(
          { userId: req.user._id },
          { $setOnInsert: { confirmedCount: derived } },
          { upsert: true, new: true, session },
        )
      }

      const full = occupied >= event.capacity
      const scheduleConflict = await memberScheduleConflict(event, [req.user._id], session)
      let status = 'Waiting'
      if (!full && !scheduleConflict) {
        if (allowance.confirmedCount >= 5) {
          const error = new Error('Participant allowance is exhausted.')
          error.statusCode = 409
          throw error
        }
        const seat = await Event.findOneAndUpdate(
          { _id: event._id, $expr: { $lt: ['$registeredCount', '$capacity'] } },
          { $inc: { registeredCount: 1 } },
          { new: true, session },
        )
        if (seat) {
          const allowanceReservation = await ParticipantAllowance.findOneAndUpdate(
            { userId: req.user._id, confirmedCount: { $lt: 5 } },
            { $inc: { confirmedCount: 1 } },
            { new: true, session },
          )
          if (!allowanceReservation) {
            await Event.updateOne({ _id: event._id }, { $inc: { registeredCount: -1 } }, { session })
            const error = new Error('Participant allowance is exhausted.')
            error.statusCode = 409
            throw error
          }
          status = 'Confirmed'
        }
      }
      const [created] = await Registration.create([{
        eventId: event._id,
        participantId: req.user._id,
        roster: [req.user._id],
        type: 'Individual',
        status,
        submittedAt: new Date(),
        waitSeq: undefined,
        divisionAtSubmission: req.user.academicDivision,
        captainAtSubmission: req.user._id,
        activeKey: `event:${event._id}:participant:${req.user._id}`,
        confirmedAt: status === 'Confirmed' ? new Date(festival.clock) : undefined,
        paymentStatus: status === 'Confirmed' && event.fee > 0 ? 'Unpaid' : 'NotRequired',
        invoice: status === 'Confirmed' ? invoiceFor(event, festival.clock) : undefined,
      }], { session })
      const entrantName = req.user.name || 'Participant'
      created.rosterAtSubmission = [{ userId: req.user._id, name: entrantName }]
      created.captainAtSubmissionSnapshot = { userId: req.user._id, name: entrantName }
      await created.save({ session })
      const sequence = await WaitSequence.findOneAndUpdate(
        { _id: 'global' },
        { $inc: { value: 1 } },
        { upsert: true, new: true, session },
      )
      created.submissionSeq = sequence.value
      if (status === 'Waiting') created.waitSeq = sequence.value
      await created.save({ session })
      await EntryMember.create([{
        entry: created._id,
        event: event._id,
        user: req.user._id,
        active: true,
      }], { session })
      await createNotice(session, {
        recipientId: req.user._id,
        eventId: event._id,
        entryId: created._id,
        action: status === 'Confirmed' ? 'Confirmed' : 'Waiting',
        message: `${event.code}: ${status === 'Confirmed' ? 'registration confirmed' : 'added to waiting list'}`,
      })
      return created
    })
    return res.status(201).json({ entry })
  } catch (error) {
    if (error.statusCode) return res.status(error.statusCode).json({ message: error.message })
    throw error
  }
}

async function createTeam(req, res) {
  try {
    const team = await runTransaction(async (session) => {
      const event = await Event.findOne({ code: req.params.code }).session(session)
      if (!event || event.format !== 'Competition') throw Object.assign(new Error('Competition was not found.'), { statusCode: 404 })
      const festival = await Festival.findById('festival').session(session)
      if (!event.published || event.cancelledAt || !isOpen(event, festival.clock)) throw Object.assign(new Error('Registration is not open.'), { statusCode: 400 })
      const name = String(req.body.name || '').trim()
      if (!name) throw Object.assign(new Error('Team name is required.'), { statusCode: 400 })
      if (await TeamMembership.exists({ competition: event._id, member: req.user._id, active: true }).session(session)) {
        throw Object.assign(new Error('Participant already belongs to a team for this competition.'), { statusCode: 409 })
      }
      if (await Registration.exists({ eventId: event._id, status: { $in: ['Confirmed', 'Waiting', 'Claiming'] }, $or: [{ participantId: req.user._id }, { roster: req.user._id }] }).session(session)) {
        throw Object.assign(new Error('Participant already has an active entry for this competition.'), { statusCode: 409 })
      }
      if (await EntryMember.exists({ event: event._id, user: req.user._id, active: true }).session(session)) {
        throw Object.assign(new Error('Participant has an active entry for this competition.'), { statusCode: 409 })
      }
      const [created] = await Team.create([{ name, eventId: event._id, captainId: req.user._id, memberIds: [req.user._id] }], { session })
      await TeamMembership.create([{ team: created._id, competition: event._id, member: req.user._id, active: true }], { session })
      const now = new Date(festival.clock)
      const otherPending = await Invitation.find({
        eventId: event._id,
        recipientId: req.user._id,
        teamId: { $ne: created._id },
        status: 'Pending',
      }).session(session)
      await Invitation.updateMany(
        { _id: { $in: otherPending.map((invitation) => invitation._id) } },
        { $set: { status: 'Expired', outcome: 'Expired', respondedAt: now } },
        { session },
      )
      for (const invitation of otherPending) {
        await Notification.create([{
          recipientId: req.user._id,
          eventId: event._id,
          entryId: null,
          action: 'Invitation expired',
          message: `${event.code}: pending invitation expired after team formation`,
          dedupeKey: `${req.user._id}:${event._id}:${invitation._id}:Expired`,
        }], { session })
      }
      return created
    })
    return res.status(201).json({ team })
  } catch (error) {
    if (error.statusCode) return res.status(error.statusCode).json({ message: error.message })
    if (error.code === 11000) return res.status(409).json({ message: 'Participant already belongs to a team for this competition.' })
    throw error
  }
}

async function inviteMember(req, res) {
  try {
    const invitation = await runTransaction(async (session) => {
      const team = await Team.findById(req.params.teamId).session(session)
      if (!team) throw Object.assign(new Error('Team was not found.'), { statusCode: 404 })
      if (String(team.captainId) !== String(req.user._id)) throw Object.assign(new Error('Only the captain can invite members.'), { statusCode: 403 })
      const event = await Event.findById(team.eventId).session(session)
      const festival = await Festival.findById('festival').session(session)
      if (!event.published || !isOpen(event, festival.clock) || team.status === 'Locked') throw Object.assign(new Error('Team membership is locked or registration is closed.'), { statusCode: 400 })
      const recipient = await User.findOne({ email: String(req.body.email || '').trim().toLowerCase(), role: 'Participant' }).session(session)
      if (!recipient) throw Object.assign(new Error('Registered participant was not found.'), { statusCode: 404 })
      if (team.memberIds.some((id) => String(id) === String(recipient._id))) throw Object.assign(new Error('Participant is already a team member.'), { statusCode: 409 })
      if (await Invitation.exists({ eventId: event._id, teamId: team._id, recipientId: recipient._id, status: 'Pending' }).session(session)) {
        throw Object.assign(new Error('A pending invitation already exists.'), { statusCode: 409 })
      }
      if (await TeamMembership.exists({ competition: event._id, member: recipient._id, active: true }).session(session)) {
        throw Object.assign(new Error('Participant already belongs to a team for this competition.'), { statusCode: 409 })
      }
      if (await Registration.exists({ eventId: event._id, status: { $in: ['Confirmed', 'Waiting', 'Claiming'] }, $or: [{ participantId: recipient._id }, { roster: recipient._id }] }).session(session)) {
        throw Object.assign(new Error('Participant already has an active entry for this competition.'), { statusCode: 409 })
      }
      const [created] = await Invitation.create([{ eventId: event._id, teamId: team._id, senderId: req.user._id, recipientId: recipient._id, status: 'Pending' }], { session })
      await Notification.create([{
        recipientId: recipient._id,
        eventId: event._id,
        entryId: null,
        action: 'Invitation',
        message: `Invitation to ${team.name} for ${event.code}`,
        dedupeKey: `${recipient._id}:${event._id}:${created._id}:Invitation`,
      }], { session })
      return created
    })
    return res.status(201).json({ invitation })
  } catch (error) {
    if (error.statusCode) return res.status(error.statusCode).json({ message: error.message })
    if (error.code === 11000) return res.status(409).json({ message: 'A pending invitation already exists.' })
    throw error
  }
}

async function respondInvitation(req, res) {
  try {
    const invitation = await runTransaction(async (session) => {
      const found = await Invitation.findById(req.params.invitationId).session(session)
      if (!found) throw Object.assign(new Error('Invitation was not found.'), { statusCode: 404 })
      if (String(found.recipientId) !== String(req.user._id)) throw Object.assign(new Error('Only the recipient can respond.'), { statusCode: 403 })
      if (found.status !== 'Pending') throw Object.assign(new Error('Invitation is no longer pending.'), { statusCode: 409 })
      const event = await Event.findById(found.eventId).session(session)
      const festival = await Festival.findById('festival').session(session)
      if (!event.published || event.cancelledAt || !isOpen(event, festival.clock)) throw Object.assign(new Error('Registration is closed.'), { statusCode: 400 })
      const decision = req.body.accept === true ? 'Accepted' : 'Declined'
      const team = await Team.findById(found.teamId).session(session)
      if (decision === 'Accepted') {
        if (team.memberIds.length >= 5) throw Object.assign(new Error('Team is full.'), { statusCode: 409 })
        if (await TeamMembership.exists({ competition: event._id, member: req.user._id, active: true }).session(session)) throw Object.assign(new Error('Participant belongs to another team.'), { statusCode: 409 })
        if (await Registration.exists({ eventId: event._id, status: { $in: ['Confirmed', 'Waiting', 'Claiming'] }, $or: [{ roster: req.user._id }, { participantId: req.user._id }] }).session(session)) throw Object.assign(new Error('Participant has an active entry for this competition.'), { statusCode: 409 })
        team.memberIds.push(req.user._id)
        await team.save({ session })
        await TeamMembership.create([{ team: team._id, competition: event._id, member: req.user._id, active: true }], { session })
        await Invitation.updateMany({ eventId: event._id, recipientId: req.user._id, status: 'Pending', _id: { $ne: found._id } }, { $set: { status: 'Expired' } }, { session })
      }
      found.status = decision
      found.outcome = decision
      found.respondedAt = new Date()
      await found.save({ session })
      await createNotice(session, {
        recipientId: team.captainId,
        eventId: event._id,
        invitationId: found._id,
        action: decision === 'Accepted' ? 'Invitation accepted' : 'Invitation declined',
        message: `${req.user.name} ${decision.toLowerCase()} invitation to ${team.name}`,
      })
      return found
    })
    return res.json({ invitation })
  } catch (error) {
    if (error.statusCode) return res.status(error.statusCode).json({ message: error.message })
    if (error.code === 11000) return res.status(409).json({ message: 'Participant or invitation state changed concurrently. Refresh and try again.' })
    throw error
  }
}

async function revokeInvitation(req, res) {
  try {
    const invitation = await runTransaction(async (session) => {
      const found = await Invitation.findById(req.params.invitationId).session(session)
      if (!found) throw Object.assign(new Error('Invitation was not found.'), { statusCode: 404 })
      const team = await Team.findById(found.teamId).session(session)
      const event = await Event.findById(found.eventId).session(session)
      const festival = await Festival.findById('festival').session(session)
      if (!isOpen(event, festival.clock)) throw Object.assign(new Error('Registration is closed.'), { statusCode: 400 })
      if (String(team.captainId) !== String(req.user._id)) throw Object.assign(new Error('Only the captain can revoke invitations.'), { statusCode: 403 })
      if (found.status !== 'Pending') throw Object.assign(new Error('Invitation is no longer pending.'), { statusCode: 409 })
      found.status = 'Revoked'
      found.outcome = 'Revoked'
      found.respondedAt = new Date()
      await found.save({ session })
      await createNotice(session, {
        recipientId: found.recipientId,
        eventId: found.eventId,
        invitationId: found._id,
        action: 'Invitation revoked',
        message: `Invitation to ${team.name} was revoked`,
      })
      return found
    })
    return res.json({ invitation })
  } catch (error) {
    if (error.statusCode) return res.status(error.statusCode).json({ message: error.message })
    throw error
  }
}

async function submitTeam(req, res) {
  try {
    const outcome = await runTransaction(async (session) => {
      const team = await Team.findById(req.params.teamId).session(session)
      if (!team) throw Object.assign(new Error('Team was not found.'), { statusCode: 404 })
      if (String(team.captainId) !== String(req.user._id)) throw Object.assign(new Error('Only the captain can submit the team.'), { statusCode: 403 })
      const event = await Event.findById(team.eventId).session(session)
      const festival = await Festival.findById('festival').session(session)
      if (!event.published || event.cancelledAt || !isOpen(event, festival.clock)) throw Object.assign(new Error('Registration is not open.'), { statusCode: 400 })
      if (team.memberIds.length < 3 || team.memberIds.length > 5) throw Object.assign(new Error('Teams must contain 3 to 5 accepted members.'), { statusCode: 400 })
      if (await Registration.exists({ teamId: team._id, status: { $in: ['Confirmed', 'Waiting'] } }).session(session)) throw Object.assign(new Error('Team entry already exists.'), { statusCode: 409 })
      for (const memberId of team.memberIds) {
        const activeOverlap = await Registration.exists({ eventId: event._id, status: { $in: ['Confirmed', 'Waiting', 'Claiming'] }, teamId: { $ne: team._id }, $or: [{ roster: memberId }, { participantId: memberId }] }).session(session)
        if (activeOverlap) throw Object.assign(new Error('One or more team members have another active entry for this event.'), { statusCode: 409 })
        if (await EntryMember.exists({ event: event._id, user: memberId, active: true }).session(session)) {
          throw Object.assign(new Error('One or more team members already have an active entry for this event.'), { statusCode: 409 })
        }
      }
      const occupied = await Registration.countDocuments({ eventId: event._id, status: 'Confirmed' }).session(session)
      await Event.updateOne({ _id: event._id }, { $set: { registeredCount: occupied } }, { session })
      const blocked = []
      for (const memberId of team.memberIds) {
        let allowance = await ParticipantAllowance.findOne({ userId: memberId }).session(session)
        if (!allowance) {
          const derived = await Registration.countDocuments({ status: 'Confirmed', $or: [{ roster: memberId }, { participantId: memberId }] }).session(session)
          allowance = await ParticipantAllowance.findOneAndUpdate(
            { userId: memberId },
            { $setOnInsert: { confirmedCount: derived } },
            { upsert: true, new: true, session },
          )
        }
        if (allowance.confirmedCount >= 5) blocked.push(memberId)
      }
      const scheduleConflict = await memberScheduleConflict(event, team.memberIds, session)
      let status = 'Waiting'
      if (occupied < event.capacity && !blocked.length && !scheduleConflict) {
        const seat = await Event.findOneAndUpdate(
          { _id: event._id, $expr: { $lt: ['$registeredCount', '$capacity'] } },
          { $inc: { registeredCount: 1 } },
          { new: true, session },
        )
        if (seat) {
          for (const memberId of team.memberIds) {
            const reservation = await ParticipantAllowance.findOneAndUpdate(
              { userId: memberId, confirmedCount: { $lt: 5 } },
              { $inc: { confirmedCount: 1 } },
              { new: true, session },
            )
            if (!reservation) throw Object.assign(new Error('Participant allowance changed.'), { statusCode: 409 })
          }
          status = 'Confirmed'
        }
      }
      const [entry] = await Registration.create([{
        eventId: event._id,
        teamId: team._id,
        roster: team.memberIds,
        originalCaptainId: team.captainId,
        type: 'Team',
        status,
        submittedAt: new Date(),
        waitSeq: undefined,
        divisionAtSubmission: (await User.findById(team.captainId).session(session))?.academicDivision,
        captainAtSubmission: team.captainId,
        activeKey: `event:${event._id}:team:${team._id}`,
        confirmedAt: status === 'Confirmed' ? new Date(festival.clock) : undefined,
        paymentStatus: status === 'Confirmed' && event.fee > 0 ? 'Unpaid' : 'NotRequired',
        invoice: status === 'Confirmed' ? invoiceFor(event, festival.clock) : undefined,
      }], { session })
      const rosterUsers = await User.find({ _id: { $in: team.memberIds } }).select('_id name').session(session)
      const captain = await User.findById(team.captainId).select('name').session(session)
      entry.rosterAtSubmission = rosterUsers.map((user) => ({ userId: user._id, name: user.name }))
      entry.captainAtSubmissionSnapshot = { userId: team.captainId, name: captain?.name || '' }
      await entry.save({ session })
      const sequence = await WaitSequence.findOneAndUpdate(
        { _id: 'global' },
        { $inc: { value: 1 } },
        { upsert: true, new: true, session },
      )
      entry.submissionSeq = sequence.value
      if (status === 'Waiting') entry.waitSeq = sequence.value
      await entry.save({ session })
      await EntryMember.create(team.memberIds.map((user) => ({
        entry: entry._id,
        event: event._id,
        user,
        active: true,
      })), { session, ordered: true })
      team.status = 'Locked'
      await team.save({ session })
      const outstanding = await Invitation.find({ teamId: team._id, status: 'Pending' }).session(session)
      await Invitation.updateMany({ _id: { $in: outstanding.map((invitation) => invitation._id) } }, { $set: { status: 'Expired', respondedAt: new Date() } }, { session })
      for (const invitation of outstanding) {
        await Notification.create([{
          recipientId: invitation.recipientId,
          eventId: event._id,
          entryId: entry._id,
          action: 'Invitation expired',
          message: `${event.code}: invitation to ${team.name} expired after team entry submission`,
          dedupeKey: `${invitation.recipientId}:${event._id}:${invitation._id}:Expired`,
        }], { session })
      }
      for (const memberId of team.memberIds) {
        await createNotice(session, {
          recipientId: memberId,
          eventId: event._id,
          entryId: entry._id,
          action: status,
          message: `${event.code}: team ${team.name} ${status === 'Confirmed' ? 'confirmed' : 'placed on waiting list'}`,
        })
      }
      return { entry, blocked }
    })
    return res.status(201).json(outcome)
  } catch (error) {
    if (error.statusCode) return res.status(error.statusCode).json({ message: error.message })
    throw error
  }
}

async function withdrawEntry(req, res) {
  try {
    const entry = await runTransaction(async (session) => {
      const found = await Registration.findById(req.params.entryId).session(session)
      if (!found) throw Object.assign(new Error('Entry was not found.'), { statusCode: 404 })
      const event = await Event.findById(found.eventId).session(session)
      const festival = await Festival.findById('festival').session(session)
      if (!isOpen(event, festival.clock)) throw Object.assign(new Error('Registration is closed.'), { statusCode: 400 })
      const isCaptain = found.type === 'Team' && String(found.originalCaptainId) === String(req.user._id)
      const isEntrant = found.type === 'Individual' && String(found.participantId) === String(req.user._id)
      const isOwner = String(event.ownerId) === String(req.user._id)
      if (!isCaptain && !isEntrant && !isOwner && req.user.role !== 'Admin') throw Object.assign(new Error('Not authorized to withdraw this entry.'), { statusCode: 403 })
      if (isOwner && req.user.role !== 'Admin' && !String(req.body.reason || '').trim()) throw Object.assign(new Error('A withdrawal reason is required.'), { statusCode: 400 })
      if (found.status === 'Withdrawn') throw Object.assign(new Error('Entry has already been withdrawn.'), { statusCode: 409 })
      const reason = String(req.body.reason || '').trim()
      const wasConfirmed = found.status === 'Confirmed'
      found.status = 'Withdrawn'
      found.activeKey = undefined
      found.withdrawnAt = new Date()
      found.withdrawalReason = reason
      found.withdrawnBy = req.user._id
      await found.save({ session })
      await EntryMember.updateMany({ entry: found._id, event: event._id }, { $set: { active: false } }, { session })
      if (found.teamId) {
        await TeamMembership.updateMany({ team: found.teamId, competition: event._id }, { $set: { active: false } }, { session })
      }
      if (wasConfirmed) {
        for (const memberId of found.roster?.length ? found.roster : [found.participantId]) {
          if (memberId) await ParticipantAllowance.updateOne({ userId: memberId, confirmedCount: { $gt: 0 } }, { $inc: { confirmedCount: -1 } }, { session })
        }
        await Event.updateOne({ _id: event._id, registeredCount: { $gt: 0 } }, { $inc: { registeredCount: -1 } }, { session })
      }
      if (found.teamId) await Team.updateOne({ _id: found.teamId }, { $set: { status: 'Open' } }, { session })
      const recipients = found.roster?.length ? found.roster : [found.participantId]
      for (const memberId of recipients) {
        await createNotice(session, {
          recipientId: memberId,
          eventId: event._id,
          entryId: found._id,
          action: 'Withdrawn',
          message: `${event.code}: entry withdrawn${reason ? ` - ${reason}` : ''}`,
        })
      }
      return { found, wasConfirmed, clock: festival.clock }
    })
    if (entry.wasConfirmed) await settleOpenEvents(entry.clock)
    return res.json({ entry: entry.found })
  } catch (error) {
    if (error.statusCode) return res.status(error.statusCode).json({ message: error.message })
    throw error
  }
}

async function notifications(req, res) {
  const items = await Notification.find({ recipientId: req.user._id }).populate('eventId', 'code title').sort({ createdAt: -1 }).limit(100)
  const unreadCount = await Notification.countDocuments({ recipientId: req.user._id, read: false })
  return res.json({ items, unreadCount })
}

async function markNotificationRead(req, res) {
  await Notification.updateOne(
    { _id: req.params.notificationId, recipientId: req.user._id },
    { $set: { read: true } },
  )
  return res.json({ ok: true })
}

async function myInvitations(req, res) {
  const received = await Invitation.find({ recipientId: req.user._id })
    .populate('eventId', 'code title')
    .populate('teamId', 'name')
    .populate('senderId', 'name email')
    .sort({ createdAt: -1 })
  const sent = await Invitation.find({ senderId: req.user._id })
    .populate('eventId', 'code title')
    .populate('teamId', 'name')
    .populate('recipientId', 'name email')
    .sort({ createdAt: -1 })
  return res.json({ received, sent })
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
  const summaries = await Promise.all(teams.map(async (team) => {
    const event = await Event.findById(team.eventId).select('code')
    const entry = await Registration.findOne({ teamId: team._id }).sort({ createdAt: -1 })
    const outstanding = await Invitation.find({ teamId: team._id, status: 'Pending' })
      .populate('recipientId', 'name email')
    return {
      ...team.toObject(),
      competitionCode: event?.code || '',
      outstandingInvitations: outstanding,
      registrationStatus: entry?.status || 'Not submitted',
    }
  }))
  return res.json({ teams: summaries, sent })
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
  try {
    const team = await runTransaction(async (session) => {
      const found = await Team.findById(req.params.teamId).session(session)
      if (!found) throw Object.assign(new Error('Team was not found.'), { statusCode: 404 })
      const event = await Event.findById(found.eventId).session(session)
      const festival = await Festival.findById('festival').session(session)
      if (!isOpen(event, festival.clock) || found.status !== 'Open') throw Object.assign(new Error('Roster changes are locked.'), { statusCode: 400 })
      if (!found.memberIds.some((id) => String(id) === String(req.user._id))) throw Object.assign(new Error('Participant is not a team member.'), { statusCode: 403 })
      if (String(found.captainId) === String(req.user._id) && found.memberIds.length > 1) throw Object.assign(new Error('Captain must transfer leadership before leaving.'), { statusCode: 400 })
      found.memberIds = found.memberIds.filter((id) => String(id) !== String(req.user._id))
      await found.save({ session })
      await TeamMembership.updateMany({ team: found._id, member: req.user._id, competition: found.eventId }, { $set: { active: false } }, { session })
      return found
    })
    return res.json({ team })
  } catch (error) {
    if (error.statusCode) return res.status(error.statusCode).json({ message: error.message })
    throw error
  }
}

async function transferCaptain(req, res) {
  try {
    const team = await runTransaction(async (session) => {
      const found = await Team.findById(req.params.teamId).session(session)
      if (!found) throw Object.assign(new Error('Team was not found.'), { statusCode: 404 })
      if (String(found.captainId) !== String(req.user._id)) throw Object.assign(new Error('Only the captain can transfer leadership.'), { statusCode: 403 })
      const event = await Event.findById(found.eventId).session(session)
      const festival = await Festival.findById('festival').session(session)
      if (!isOpen(event, festival.clock) || found.status !== 'Open') throw Object.assign(new Error('Roster changes are locked.'), { statusCode: 400 })
      const nextCaptain = found.memberIds.find((id) => String(id) === String(req.body.memberId))
      if (!nextCaptain) throw Object.assign(new Error('New captain must be an accepted team member.'), { statusCode: 400 })
      found.captainId = nextCaptain
      await found.save({ session })
      return found
    })
    return res.json({ team })
  } catch (error) {
    if (error.statusCode) return res.status(error.statusCode).json({ message: error.message })
    throw error
  }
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
  const rankedWaiting = rankClaims(waiting.map((entry) => ({ entry }))).map(({ entry }) => entry)
  const blocked = []
  for (const entry of rankedWaiting) {
    const blockingMembers = []
    const memberIds = entry.roster?.length ? entry.roster : (entry.participantId ? [entry.participantId] : [])
    for (const memberId of memberIds) {
      const allowance = await ParticipantAllowance.findOne({ userId: memberId })
      if ((allowance?.confirmedCount || 0) >= 5 || (!allowance && await confirmedCount(memberId) >= 5)) {
        blockingMembers.push(memberId)
      }
    }
    if (blockingMembers.length) blocked.push({ entryId: entry._id, memberIds: blockingMembers })
  }
  const occupied = entries.filter((entry) => entry.status === 'Confirmed').length
  return res.json({
    event: { code: event.code, title: event.title, capacity: event.capacity, occupied, vacancies: Math.max(0, event.capacity - occupied), queueSize: waiting.length },
    entries,
    waiting: rankedWaiting,
    orderedClaims: rankedWaiting.map((entry) => ({
      entryId: entry._id,
      status: entry.status,
      waitSeq: entry.waitSeq,
      divisionAtSubmission: entry.divisionAtSubmission,
      blockingMembers: blocked.find((claim) => String(claim.entryId) === String(entry._id))?.memberIds || [],
    })),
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
  inviteMember,
  notifications,
  markNotificationRead,
  teamDetails,
  leaveTeam,
  transferCaptain,
  ownerEventRegistrations,
  myInvitations,
  myTeams,
}
