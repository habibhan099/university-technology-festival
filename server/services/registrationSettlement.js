const Event = require('../models/Event')
const Registration = require('../models/Registration')
const Team = require('../models/Team')
const Invitation = require('../models/Invitation')
const Notification = require('../models/Notification')
const User = require('../models/User')
const Festival = require('../models/Festival')
const ParticipantAllowance = require('../models/ParticipantAllowance')
const AuditLog = require('../models/AuditLog')
const { runTransaction } = require('../utils/transactions')
const { invoiceFor } = require('../utils/invoice')
const { memberScheduleConflict } = require('../utils/memberScheduleConflict')
const { rankClaims, sortOpenEvents, isOpen, closingEventsForClock } = require('../utils/festivalRules')

async function notify(recipientId, eventId, entryId, action, message) {
  const dedupeKey = [recipientId, eventId || 'none', entryId || 'none', action].join(':')
  try {
    await Notification.create({ recipientId, eventId, entryId, action, message, dedupeKey })
  } catch (error) {
    if (error.code !== 11000) throw error
  }
}

async function confirmedCount(userId, session) {
  let query = Registration.countDocuments({
    status: 'Confirmed',
    $or: [{ participantId: userId }, { roster: userId }],
  })
  if (session) query = query.session(session)
  return query
}

async function claimRoster(entry) {
  if (entry.roster?.length) return entry.roster.map(String)
  if (entry.participantId) return [String(entry.participantId)]
  return []
}

async function claimEligible(entry, event, session) {
  const roster = await claimRoster(entry)
  if (await memberScheduleConflict(event, roster, session)) return false
  for (const memberId of roster) {
    let allowance = await ParticipantAllowance.findOne({ userId: memberId }).session(session)
    if (!allowance) {
      const derived = await confirmedCount(memberId, session)
      allowance = await ParticipantAllowance.findOneAndUpdate(
        { userId: memberId },
        { $setOnInsert: { confirmedCount: derived } },
        { upsert: true, new: true, session },
      )
    }
    if (allowance.confirmedCount >= 5) return false
  }
  return true
}

async function settleEvent(event, clock) {
  return runTransaction(async (session) => {
    // Always re-read inside the transaction. The caller may have fetched an
    // event immediately before a concurrent move, capacity edit or cancel.
    const currentEvent = await Event.findById(event._id).session(session)
    if (!currentEvent || !currentEvent.published || currentEvent.cancelledAt || !isOpen(currentEvent, clock)) return

    let occupied = await Registration.countDocuments({ eventId: currentEvent._id, status: 'Confirmed' }).session(session)
    await Event.updateOne({ _id: currentEvent._id }, { $set: { registeredCount: occupied } }, { session })
    let vacancies = currentEvent.capacity - occupied
    if (vacancies <= 0) return
    const waiting = await Registration.find({ eventId: currentEvent._id, status: 'Waiting' }).session(session)
    const ranked = waiting.map((entry) => ({ entry, division: ({ C: 0, B: 1, A: 2 }[entry.divisionAtSubmission || 'A']) }))
    for (const { entry } of rankClaims(ranked)) {
      if (vacancies <= 0) break
      if (!await claimEligible(entry, currentEvent, session)) continue
      const claimed = await Registration.findOneAndUpdate(
        { _id: entry._id, status: 'Waiting' },
        { $set: { status: 'Claiming' } },
        { new: true, session },
      )
      if (!claimed) continue
      const capacityClaim = await Event.findOneAndUpdate(
        { _id: currentEvent._id, published: true, cancelledAt: null, $expr: { $lt: ['$registeredCount', '$capacity'] } },
        { $inc: { registeredCount: 1 } },
        { new: true, session },
      )
      if (!capacityClaim) {
        await Registration.updateOne({ _id: entry._id, status: 'Claiming' }, { $set: { status: 'Waiting' } }, { session })
        break
      }
      claimed.status = 'Confirmed'
      claimed.confirmedAt = new Date(clock)
      claimed.invoice = invoiceFor(currentEvent, clock)
      claimed.paymentStatus = claimed.invoice.charge > 0 ? 'Unpaid' : 'NotRequired'
      await claimed.save({ session })
      const reservedMembers = []
      let allowanceBlocked = false
      for (const memberId of await claimRoster(entry)) {
        const reservation = await ParticipantAllowance.findOneAndUpdate(
          { userId: memberId, confirmedCount: { $lt: 5 } },
          { $inc: { confirmedCount: 1 } },
          { new: true, session },
        )
        if (!reservation) { allowanceBlocked = true; break }
        reservedMembers.push(memberId)
      }
      if (allowanceBlocked) {
        for (const memberId of reservedMembers) {
          await ParticipantAllowance.updateOne({ userId: memberId, confirmedCount: { $gt: 0 } }, { $inc: { confirmedCount: -1 } }, { session })
        }
        await Event.updateOne({ _id: currentEvent._id, registeredCount: { $gt: 0 } }, { $inc: { registeredCount: -1 } }, { session })
        claimed.status = 'Waiting'
        claimed.confirmedAt = undefined
        claimed.invoice = undefined
        claimed.paymentStatus = 'NotRequired'
        await claimed.save({ session })
        continue
      }
      // Only record a promotion after every member's allowance reservation
      // succeeded. A concurrent allowance change can otherwise roll the claim
      // back to Waiting while leaving a false Confirmed audit entry behind.
      await AuditLog.create([{
        eventId: currentEvent._id,
        entryId: claimed._id,
        actorRole: 'System',
        actorName: 'System',
        action: 'WaitingListPromotion',
        festivalTime: new Date(clock),
        before: { status: 'Waiting' },
        after: { status: 'Confirmed', confirmedAt: clock, invoice: claimed.invoice },
      }], { session })
      for (const memberId of await claimRoster(entry)) {
        await Notification.create([{
          recipientId: memberId,
          eventId: currentEvent._id,
          entryId: entry._id,
          action: 'Promotion',
          message: `${currentEvent.code}: entry promoted to confirmed`,
          dedupeKey: `${memberId}:${currentEvent._id}:${entry._id}:Promotion`,
        }], { session })
      }
      vacancies -= 1
    }
    occupied = await Registration.countDocuments({ eventId: currentEvent._id, status: 'Confirmed' }).session(session)
    await Event.updateOne({ _id: currentEvent._id }, { $set: { registeredCount: occupied } }, { session })
  })
}

async function settleOpenEvents(clock) {
  // Only an event with a waiting claim can need automatic promotion. Avoid
  // starting a transaction for every open event on every HTTP request.
  const queuedEventIds = await Registration.distinct('eventId', { status: 'Waiting' })
  if (!queuedEventIds.length) return
  const events = await Event.find({
    _id: { $in: queuedEventIds },
    published: true,
    cancelledAt: null,
  })
  const open = events.filter((event) => isOpen(event, clock))
  for (const event of sortOpenEvents(open)) await settleEvent(event, clock)
}

async function processClockClosings(clock, previousClock) {
  const festival = await Festival.findById('festival')
  if (!festival) return
  const processedIds = (festival.processedClosingEventIds || []).map((id) => id.toString())
  const lower = previousClock ? new Date(previousClock).getTime() : null
  const upper = new Date(clock).getTime()
  const closingEvents = await Event.find({
    _id: { $nin: processedIds },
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
        await AuditLog.create([{ eventId:event._id, entryId:entry._id, actorRole:'System', actorName:'System', action:'WaitingListExpired', festivalTime:new Date(clock), before:{status:'Waiting'}, after:{status:'Expired'} }], { session })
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
