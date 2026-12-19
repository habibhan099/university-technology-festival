const Event = require('../models/Event')
const Registration = require('../models/Registration')
const Team = require('../models/Team')
const Invitation = require('../models/Invitation')
const Notification = require('../models/Notification')
const User = require('../models/User')
const Festival = require('../models/Festival')
const ParticipantAllowance = require('../models/ParticipantAllowance')
const { runTransaction } = require('../utils/transactions')

async function notify(recipientId, eventId, entryId, action, message) {
  const dedupeKey = [recipientId, eventId || 'none', entryId || 'none', action].join(':')
  try {
    await Notification.create({ recipientId, eventId, entryId, action, message, dedupeKey })
  } catch (error) {
    if (error.code !== 11000) throw error
  }
}

function rankClaims(claims) {
  return [...claims].sort((a, b) =>
    ({ C: 0, B: 1, A: 2 }[a.entry.divisionAtSubmission || 'A'] -
      ({ C: 0, B: 1, A: 2 }[b.entry.divisionAtSubmission || 'A'])) ||
    (Number(a.entry.waitSeq || 0) - Number(b.entry.waitSeq || 0)))
}

function closingEventsForClock(events, upperClock, lowerClock, processedIds = []) {
  const upper = new Date(upperClock).getTime()
  const lower = lowerClock ? new Date(lowerClock).getTime() : null
  const processed = new Set(processedIds.map(String))
  return events.filter((event) => {
    const closing = new Date(event.closing).getTime()
    return closing <= upper &&
      (lower === null || closing > lower) &&
      !processed.has(String(event._id))
  })
}

async function confirmedCount(userId, session) {
  let query = Registration.countDocuments({
    status: 'Confirmed',
    $or: [{ participantId: userId }, { roster: userId }],
  })
  if (session) query = query.session(session)
  return query
}

function isOpen(event, clock) {
  const now = new Date(clock).getTime()
  return now >= new Date(event.opening).getTime() && now < new Date(event.closing).getTime()
}

async function claimRoster(entry) {
  if (entry.roster?.length) return entry.roster.map(String)
  if (entry.participantId) return [String(entry.participantId)]
  return []
}

async function claimEligible(entry) {
  for (const memberId of await claimRoster(entry)) {
    const allowance = await ParticipantAllowance.findOne({ userId: memberId }).catch(() => null)
    if (allowance && allowance.confirmedCount >= 5) return false
    if (!allowance && await confirmedCount(memberId) >= 5) return false
  }
  return true
}

async function priorityDivision(entry) {
  let captainId = entry.originalCaptainId || entry.participantId
  if (!captainId && entry.teamId) {
    const team = await Team.findById(entry.teamId).select('captainId')
    captainId = team?.captainId
  }
  const captain = captainId ? await User.findById(captainId).select('academicDivision') : null
  const division = captain?.academicDivision || 'A'
  return { C: 0, B: 1, A: 2 }[division] ?? 2
}

async function settleEvent(event, clock) {
  return runTransaction(async (session) => {
    if (!isOpen(event, clock)) return
    let occupied = await Registration.countDocuments({ eventId: event._id, status: 'Confirmed' }).session(session)
    await Event.updateOne({ _id: event._id }, { $set: { registeredCount: occupied } }, { session })
    let vacancies = event.capacity - occupied
    if (vacancies <= 0) return
    const waiting = await Registration.find({ eventId: event._id, status: 'Waiting' }).session(session)
    const ranked = []
    for (const entry of waiting) ranked.push({ entry, division: ({ C: 0, B: 1, A: 2 }[entry.divisionAtSubmission || 'A']) })
    for (const { entry } of rankClaims(ranked)) {
      if (vacancies <= 0) break
      if (!await claimEligible(entry)) continue
      const claimed = await Registration.findOneAndUpdate(
        { _id: entry._id, status: 'Waiting' },
        { $set: { status: 'Claiming' } },
        { new: true, session },
      )
      if (!claimed) continue
      const capacityClaim = await Event.findOneAndUpdate(
        { _id: event._id, $expr: { $lt: ['$registeredCount', '$capacity'] } },
        { $inc: { registeredCount: 1 } },
        { new: true, session },
      )
      if (!capacityClaim) {
        await Registration.updateOne({ _id: entry._id, status: 'Claiming' }, { $set: { status: 'Waiting' } }, { session })
        break
      }
      claimed.status = 'Confirmed'
      claimed.confirmedAt = new Date(clock)
      await claimed.save({ session })
      for (const memberId of await claimRoster(entry)) {
        await ParticipantAllowance.updateOne(
          { userId: memberId },
          { $inc: { confirmedCount: 1 } },
          { session },
        )
      }
      for (const memberId of await claimRoster(entry)) {
        await Notification.create([{
          recipientId: memberId,
          eventId: event._id,
          entryId: entry._id,
          action: 'Promotion',
          message: `${event.code}: entry promoted to confirmed`,
          dedupeKey: `${memberId}:${event._id}:${entry._id}:Promotion`,
        }], { session })
      }
      vacancies -= 1
    }
    occupied = await Registration.countDocuments({ eventId: event._id, status: 'Confirmed' }).session(session)
    await Event.updateOne({ _id: event._id }, { $set: { registeredCount: occupied } }, { session })
  })
}

async function settleOpenEvents(clock) {
  const events = await Event.find({ published: true })
  const open = events.filter((event) => isOpen(event, clock))
  open.sort((a, b) =>
    a.capacity - b.capacity ||
    (a.code < b.code ? -1 : a.code > b.code ? 1 : 0))
  for (const event of open) await settleEvent(event, clock)
}

async function processClockClosings(clock, previousClock) {
  const festival = await Festival.findById('festival')
  const lower = previousClock ? new Date(previousClock).getTime() : null
  const upper = new Date(clock).getTime()
  const closingEvents = await Event.find({
    closing: { $lte: new Date(upper), ...(lower === null ? {} : { $gt: new Date(lower) }) },
  }).sort({ closing: 1, code: 1 })
  for (const event of closingEvents) {
    await runTransaction(async (session) => {
      const currentFestival = await Festival.findById('festival').session(session)
      const processed = new Set((currentFestival.processedClosingEventIds || []).map(String))
      if (processed.has(String(event._id))) return
      const waiting = await Registration.find({ eventId: event._id, status: 'Waiting' }).session(session)
      for (const entry of waiting) {
        entry.status = 'Expired'
        entry.activeKey = undefined
        await entry.save({ session })
        for (const memberId of await claimRoster(entry)) {
          await Notification.create([{
            recipientId: memberId,
            eventId: event._id,
            entryId: entry._id,
            action: 'Waiting-list expiry',
            message: `${event.code}: waiting-list entry expired`,
            dedupeKey: `${memberId}:${event._id}:${entry._id}:Waiting-list expiry`,
          }], { session })
        }
        if (entry.teamId) await Team.updateOne({ _id: entry.teamId }, { $set: { status: 'Open' } }, { session })
      }
      const pending = await Invitation.find({ eventId: event._id, status: 'Pending' }).session(session)
      await Invitation.updateMany({ _id: { $in: pending.map((invitation) => invitation._id) } }, { $set: { status: 'Expired', respondedAt: new Date() } }, { session })
      for (const invitation of pending) {
        await Notification.create([{
          recipientId: invitation.recipientId,
          eventId: event._id,
          action: 'Invitation expired',
          message: `${event.code}: team invitation expired`,
          dedupeKey: `${invitation.recipientId}:${event._id}:${invitation._id}:Expired`,
        }], { session })
      }
      processed.add(String(event._id))
      await Festival.updateOne({ _id: 'festival' }, { $set: { processedClosingEventIds: [...processed].map((id) => id) } }, { session })
    })
  }
}

module.exports = { notify, confirmedCount, isOpen, claimRoster, claimEligible, rankClaims, closingEventsForClock, settleEvent, settleOpenEvents, processClockClosings }
