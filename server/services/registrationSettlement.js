const Event = require('../models/Event')
const Registration = require('../models/Registration')
const Team = require('../models/Team')
const Invitation = require('../models/Invitation')
const Notification = require('../models/Notification')
const User = require('../models/User')
const Festival = require('../models/Festival')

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
    a.division - b.division ||
    new Date(a.entry.submittedAt).getTime() - new Date(b.entry.submittedAt).getTime() ||
    String(a.entry._id).localeCompare(String(b.entry._id)))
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
    if (await confirmedCount(memberId) >= 5) return false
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
  if (!isOpen(event, clock)) return
  let occupied = await Registration.countDocuments({ eventId: event._id, status: 'Confirmed' })
  await Event.updateOne({ _id: event._id }, { $set: { registeredCount: occupied } })
  let vacancies = event.capacity - occupied
  if (vacancies <= 0) return

  const waiting = await Registration.find({ eventId: event._id, status: 'Waiting' })
  const ranked = []
  for (const entry of waiting) ranked.push({ entry, division: await priorityDivision(entry) })
  const ordered = rankClaims(ranked)

  for (const { entry } of ordered) {
    if (vacancies <= 0) break
    if (!await claimEligible(entry)) continue
    const claimed = await Registration.findOneAndUpdate(
      { _id: entry._id, status: 'Waiting' },
      { $set: { status: 'Claiming' } },
      { new: true },
    )
    if (!claimed) continue
    const capacityClaim = await Event.findOneAndUpdate(
      { _id: event._id, $expr: { $lt: ['$registeredCount', '$capacity'] } },
      { $inc: { registeredCount: 1 } },
      { new: true },
    )
    if (!capacityClaim) {
      await Registration.updateOne({ _id: entry._id, status: 'Claiming' }, { $set: { status: 'Waiting' } })
      break
    }
    claimed.status = 'Confirmed'
    claimed.confirmedAt = new Date()
    await claimed.save()
    const roster = await claimRoster(entry)
    for (const memberId of roster) {
      await notify(memberId, event._id, entry._id, 'Promotion', `${event.code}: entry promoted to confirmed`)
    }
    vacancies -= 1
  }
  occupied = await Registration.countDocuments({ eventId: event._id, status: 'Confirmed' })
  await Event.updateOne({ _id: event._id }, { $set: { registeredCount: occupied } })
}

async function settleOpenEvents(clock) {
  const events = await Event.find({ published: true })
  const open = events.filter((event) => isOpen(event, clock))
  open.sort((a, b) => a.capacity - b.capacity || a.code.localeCompare(b.code))
  for (const event of open) await settleEvent(event, clock)
}

async function processClockClosings(clock, previousClock) {
  const festival = await Festival.findById('festival')
  const processed = new Set((festival?.processedClosingEventIds || []).map(String))
  const lower = previousClock ? new Date(previousClock).getTime() : null
  const upper = new Date(clock).getTime()
  const closingFilter = {
    closing: { $lte: new Date(upper), ...(lower === null ? {} : { $gt: new Date(lower) }) },
  }
  const closingEvents = await Event.find(closingFilter)
  for (const event of closingEvents) {
    if (processed.has(String(event._id))) continue
    const waiting = await Registration.find({ eventId: event._id, status: 'Waiting' })
    for (const entry of waiting) {
      entry.status = 'Expired'
      entry.activeKey = undefined
      await entry.save()
      const roster = await claimRoster(entry)
      for (const memberId of roster) {
        await notify(memberId, event._id, entry._id, 'Waiting-list expiry', `${event.code}: waiting-list entry expired`)
      }
      if (entry.teamId) await Team.updateOne({ _id: entry.teamId }, { $set: { status: 'Open' } })
    }
    const pendingInvitations = await Invitation.find({ eventId: event._id, status: 'Pending' })
    await Invitation.updateMany({ _id: { $in: pendingInvitations.map((invitation) => invitation._id) } }, { $set: { status: 'Expired' } })
    for (const invitation of pendingInvitations) {
      await notify(invitation.recipientId, event._id, null, 'Invitation expired', `${event.code}: team invitation expired`)
    }
    processed.add(String(event._id))
  }
  await Festival.updateOne({ _id: 'festival' }, { $set: { processedClosingEventIds: [...processed].map((id) => id) } })
}

module.exports = { notify, confirmedCount, isOpen, claimRoster, claimEligible, rankClaims, closingEventsForClock, settleEvent, settleOpenEvents, processClockClosings }
