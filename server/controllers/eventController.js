const mongoose = require('mongoose')
const Event = require('../models/Event')
const Festival = require('../models/Festival')
const Registration = require('../models/Registration')
const ParticipantAllowance = require('../models/ParticipantAllowance')
const Venue = require('../models/Venue')
const { runTransaction } = require('../utils/transactions')
const { getFestival } = require('../models/store')
const { parsePakistanDate, parsePakistanDateTime } = require('../utils/date')
const { getEventState, competitionRuleAllows } = require('../utils/eventRules')
const { invoiceFor } = require('../utils/invoice')

function eventPublic(event, clock, includePublished = false) {
  const registeredCount = event.registeredCount || 0
  return {
    id: event._id,
    code: event.code,
    title: event.title,
    description: event.description,
    format: event.format,
    capacity: event.capacity,
    registeredCount,
    availableSeats: event.cancelledAt ? 0 : Math.max(0, event.capacity - registeredCount),
    fee: event.fee,
    opening: event.opening,
    closing: event.closing,
    organizerName: event.ownerId?.name || '',
    venue: event.venueId?.name || event.venueId?.code || null,
    venueId: event.venueId?._id || event.venueId || null,
    festivalDay: event.cancelledAt ? null : event.festivalDay || null,
    sessionStart: event.cancelledAt ? null : event.sessionStart || null,
    sessionEnd: event.cancelledAt ? null : event.sessionEnd || null,
    scheduleVersion: event.scheduleVersion || 0,
    cancelledAt: event.cancelledAt || null,
    cancellationReason: event.cancellationReason || null,
    state: event.cancelledAt ? 'Cancelled' : getEventState(event, clock),
    ...(includePublished ? { published: event.published } : {}),
  }
}

function validateEventInput(body, festivalFirstDate) {
  const code = String(body.code || '').trim()
  const title = String(body.title || '').trim()
  const description = String(body.description || '').trim()
  const format = String(body.format || '')
  const capacity = Number(body.capacity)
  const fee = Number(body.fee)
  const opening = parsePakistanDateTime(body.opening)
  const closing = parsePakistanDateTime(body.closing)
  const firstDate = parsePakistanDate(festivalFirstDate)

  if (!/^[A-Z0-9]+$/.test(code)) {
    return { error: 'Event code must contain uppercase English letters and digits only.' }
  }
  if (!title || !description) {
    return { error: 'Title and description must not be blank.' }
  }
  if (!['Workshop', 'Competition'].includes(format)) {
    return { error: 'Format must be Workshop or Competition.' }
  }
  if (!Number.isSafeInteger(capacity) || capacity < 1 || capacity > Math.floor(Number.MAX_SAFE_INTEGER / 5)) {
    return { error: 'Capacity must be a positive whole number.' }
  }
  if (!Number.isSafeInteger(fee) || fee < 0) {
    return { error: 'Fee must be a nonnegative whole number in PKR.' }
  }
  if (!opening || !closing) {
    return { error: 'Registration opening and closing must be valid Pakistan date and time values.' }
  }
  if (opening.getTime() >= closing.getTime()) {
    return { error: 'Registration opening must be before closing.' }
  }
  if (!firstDate || closing.getTime() >= firstDate.getTime()) {
    return { error: 'Registration closing must be before 00:00 on the first festival date.' }
  }
  return {
    code,
    title,
    description,
    format,
    capacity,
    fee,
    opening: opening.toISOString(),
    closing: closing.toISOString(),
  }
}

function publishedEvents() {
  return Event.find({ published: true }).populate('ownerId', 'name').populate('venueId', 'code name').lean()
}

function catalogQuery(query) {
  const search = String(query.search || '').trim().toLowerCase()
  const format = String(query.format || '')
  const state = String(query.state || '')
  const sort = String(query.sort || 'default')
  const page = Number.parseInt(query.page || '1', 10)
  const day = query.day ? Number(query.day) : null
  const venue = String(query.venue || '')

  if (format && !['Workshop', 'Competition'].includes(format)) {
    return { error: 'Invalid format filter.' }
  }
  if (state && !['Upcoming', 'Open', 'Closed', 'Cancelled'].includes(state)) {
    return { error: 'Invalid state filter.' }
  }
  if (!['default', 'fee-asc', 'fee-desc', 'closing-asc', 'closing-desc'].includes(sort)) {
    return { error: 'Invalid sort option.' }
  }
  if (day !== null && (!Number.isInteger(day) || day < 1 || day > 3)) return { error: 'Invalid festival day filter.' }
  if (!Number.isInteger(page) || page < 1) {
    return { error: 'Invalid page.' }
  }
  return { search, format, state, sort, page, day, venue }
}

function sortCatalog(events, sort) {
  const stateRank = { Closed: 0, Upcoming: 1, Open: 2, Cancelled: 3 }
  const compareCode = (a, b) => a.code.localeCompare(b.code)
  const compareClosing = (a, b) =>
    new Date(a.closing).getTime() - new Date(b.closing).getTime() || compareCode(a, b)

  if (sort === 'fee-asc') {
    return events.sort((a, b) => a.fee - b.fee || compareCode(a, b))
  }
  if (sort === 'fee-desc') {
    return events.sort((a, b) => b.fee - a.fee || compareCode(a, b))
  }
  if (sort === 'closing-asc') return events.sort(compareClosing)
  if (sort === 'closing-desc') {
    return events.sort((a, b) =>
      new Date(b.closing).getTime() - new Date(a.closing).getTime() || compareCode(a, b))
  }
  return events.sort((a, b) =>
    stateRank[a.state] - stateRank[b.state] ||
    compareClosing(a, b),
  )
}

async function listPublished(req, res) {
  const filters = catalogQuery(req.query)
  if (filters.error) return res.status(400).json({ message: filters.error })
  const festival = await getFestival()

  let events = (await publishedEvents()).map((event) => ({
    ...event,
    state: event.cancelledAt ? 'Cancelled' : getEventState(event, festival.clock),
  }))
  events = events.filter((event) =>
    (!filters.search || event.title.toLowerCase().includes(filters.search)) &&
    (!filters.format || event.format === filters.format) &&
    (!filters.state || event.state === filters.state) &&
    (!filters.day || event.festivalDay === filters.day) &&
    (!filters.venue || String(event.venueId?._id || event.venueId || '') === filters.venue || event.venueId?.code === filters.venue),
  )
  events = sortCatalog(events, filters.sort)

  const total = events.length
  const pages = Math.max(1, Math.ceil(total / 6))
  const page = Math.min(filters.page, pages)
  const items = events.slice((page - 1) * 6, page * 6)
    .map((event) => eventPublic(event, festival.clock))
  return res.json({ items, total, page, pages, clock: festival.clock })
}

async function home(req, res) {
  const festival = await getFestival()
  const clock = new Date(festival.clock).getTime()
  const events = await publishedEvents()
  const nextEvents = events
    .filter((event) => !event.cancelledAt && new Date(event.closing).getTime() > clock)
    .sort((a, b) =>
      new Date(a.closing).getTime() - new Date(b.closing).getTime() ||
      a.code.localeCompare(b.code))
    .slice(0, 3)
    .map((event) => eventPublic(event, festival.clock))

  return res.json({
    totalPublished: events.length,
    nextEvents,
  })
}

async function openEvents(req, res) {
  const festival = await getFestival()
  const items = (await publishedEvents())
    .filter((event) => !event.cancelledAt && getEventState(event, festival.clock) === 'Open')
    .map((event) => eventPublic(event, festival.clock))
  return res.json({ items })
}

async function mine(req, res) {
  const search = String(req.query.search || '').trim().toLowerCase()
  const festival = await getFestival()
  const ownedEvents = await Event.find({ ownerId: req.user._id }).populate('ownerId', 'name')
  const events = ownedEvents
    .filter((event) =>
      !search ||
      event.title.toLowerCase().includes(search) ||
      event.code.toLowerCase().includes(search))
    .map((event) => eventPublic(event, festival.clock, true))

  const counts = { Draft: 0, Upcoming: 0, Open: 0, Closed: 0, Cancelled: 0 }
  ownedEvents.forEach((event) => {
    if (!event.published) counts.Draft += 1
    else counts[event.cancelledAt ? 'Cancelled' : getEventState(event, festival.clock)] += 1
  })
  return res.json({ events, counts })
}

async function allEvents(req, res) {
  const festival = await getFestival()
  const events = await Event.find({}).populate('ownerId', 'name')
  const counts = { Draft: 0, Upcoming: 0, Open: 0, Closed: 0, Cancelled: 0 }
  events.forEach((event) => {
    if (event.published) counts[event.cancelledAt ? 'Cancelled' : getEventState(event, festival.clock)] += 1
    else counts.Draft += 1
  })
  return res.json({
    events: events.map((event) => eventPublic(event, festival.clock, true)),
    counts,
  })
}

async function getEvent(req, res) {
  const event = await Event.findOne({ code: req.params.code }).populate('ownerId', 'name').populate('venueId', 'code name')
  if (!event) return res.status(404).json({ message: 'Event was not found.' })
  if (!event.published && (!req.user ||
      (req.user.id !== event.ownerId.id && req.user.role !== 'Admin'))) {
    return res.status(403).json({ message: 'Access is not allowed.' })
  }
  const festival = await getFestival()
  const participantRegistration = req.user?.role === 'Participant'
    ? await Registration.findOne({
        eventId: event._id,
        $or: [{ participantId: req.user._id }, { roster: req.user._id }],
        status: { $in: ['Confirmed', 'Waiting'] },
      }).lean()
    : null
  const occupied = await Registration.countDocuments({ eventId: event._id, status: 'Confirmed' })
  const queueSize = await Registration.countDocuments({ eventId: event._id, status: 'Waiting' })
  let allowance = null
  if (req.user?.role === 'Participant') {
    const allowanceRecord = await ParticipantAllowance.findOne({ userId: req.user._id })
    allowance = allowanceRecord
      ? allowanceRecord.confirmedCount
      : await Registration.countDocuments({
          status: 'Confirmed',
          $or: [{ roster: req.user._id }, { participantId: req.user._id }],
        })
  }
  return res.json({
    ...eventPublic(event, festival.clock, true),
    vacancies: event.cancelledAt ? 0 : Math.max(0, event.capacity - occupied),
    occupied,
    queueSize,
    ...(req.user?.role === 'Participant'
      ? {
          registered: Boolean(participantRegistration),
          myStatus: participantRegistration?.status || null,
          remainingAllowance: Math.max(0, 5 - allowance),
          paymentStatus: participantRegistration?.paymentStatus || null,
        }
      : {}),
  })
}

async function myRegistrations(req, res) {
  const festival = await getFestival()
  const registrations = await Registration.find({ participantId: req.user._id })
    .populate({ path: 'eventId', populate: { path: 'ownerId', select: 'name' } })
    .sort({ createdAt: -1 })
  const items = registrations
    .filter((registration) => registration.eventId)
    .map((registration) => ({
      event: eventPublic(registration.eventId, festival.clock, true),
      registeredAt: registration.createdAt,
      paymentStatus: registration.paymentStatus,
    }))
  return res.json({ items })
}

function registrationError(statusCode, message) {
  const error = new Error(message)
  error.statusCode = statusCode
  return error
}

async function registerForEvent(req, res) {
  await Registration.init()
  const session = await mongoose.startSession()
  let outcome

  try {
    await session.withTransaction(async () => {
      const festival = await Festival.findById('festival').session(session)
      const event = await Event.findOne({
        code: req.params.code,
        published: true,
      }).session(session)

      if (!event) {
        throw registrationError(404, 'Event is not available for registration.')
      }
      if (event.cancelledAt || getEventState(event, festival.clock) !== 'Open') {
        throw registrationError(400, 'Registration is not open for this event.')
      }

      const existing = await Registration.exists({
        eventId: event._id,
        participantId: req.user._id,
      }).session(session)
      if (existing) {
        throw registrationError(409, 'You are already registered for this event.')
      }

      const seat = await Event.updateOne(
        {
          _id: event._id,
          published: true,
          $or: [
            { registeredCount: { $lt: event.capacity } },
            { registeredCount: { $exists: false } },
          ],
        },
        { $inc: { registeredCount: 1 } },
        { session },
      )
      if (seat.matchedCount !== 1) {
        throw registrationError(409, 'This event has reached its capacity.')
      }

      const paymentStatus = event.fee > 0 ? 'Unpaid' : 'NotRequired'
      const [registration] = await Registration.create(
        [{
          eventId: event._id,
          participantId: req.user._id,
          roster: [req.user._id],
          type: 'Individual',
          status: 'Confirmed',
          activeKey: `event:${event._id}:participant:${req.user._id}`,
          submittedAt: new Date(),
          confirmedAt: new Date(),
          paymentStatus,
          invoice: invoiceFor(event, new Date()),
        }],
        { session },
      )
      outcome = { eventId: event._id, clock: festival.clock, registration }
    })
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({ message: error.message })
    }
    if (error.code === 11000) {
      return res.status(409).json({ message: 'You are already registered for this event.' })
    }
    throw error
  } finally {
    await session.endSession()
  }

  const event = await Event.findById(outcome.eventId).populate('ownerId', 'name')
  const paymentDue = outcome.registration.paymentStatus === 'Unpaid'
  return res.status(201).json({
    message: paymentDue
      ? 'Registration confirmed. Payment is due; no online payment was collected.'
      : 'Registration confirmed. No payment is required.',
    paymentStatus: outcome.registration.paymentStatus,
    event: eventPublic(event, outcome.clock, true),
  })
}

async function create(req, res) {
  const festival = await getFestival()
  const values = validateEventInput(req.body, festival.firstDate)
  if (values.error) return res.status(400).json({ message: values.error })
  let event
  try {
    event = await Event.create({
      ...values,
      published: false,
      ownerId: req.user._id,
    })
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ message: 'Event code is already in use.' })
    }
    throw error
  }
  await event.populate('ownerId', 'name')
  return res.status(201).json(eventPublic(event, festival.clock, true))
}

async function update(req, res) {
  try {
    const updated = await runTransaction(async (session) => {
      const event = await Event.findOne({ code: req.params.code }).session(session)
      if (!event) throw Object.assign(new Error('Event was not found.'), { statusCode: 404 })
      if (event.cancelledAt) throw Object.assign(new Error('Cancelled event records cannot be edited.'), { statusCode: 409 })
      if (event.ownerId.toString() !== req.user.id) throw Object.assign(new Error('Only the event owner can edit it.'), { statusCode: 403 })
      if (String(req.body.code || '') !== event.code) throw Object.assign(new Error('Event code is immutable.'), { statusCode: 400 })

      const festival = await Festival.findById('festival').session(session)
      const state = getEventState(event, festival.clock)
      if (event.published && state !== 'Upcoming') {
        const title = String(req.body.title || '').trim()
        const description = String(req.body.description || '').trim()
        const opening = parsePakistanDateTime(req.body.opening)
        const closing = parsePakistanDateTime(req.body.closing)
        const unchanged =
          String(req.body.format || '') === event.format &&
          Number(req.body.capacity) === event.capacity &&
          Number(req.body.fee) === event.fee &&
          opening?.toISOString() === event.opening.toISOString() &&
          closing?.toISOString() === event.closing.toISOString()
        if (!title || !description || !unchanged) {
          throw Object.assign(new Error('Only title and description can be edited after registration opens.'), { statusCode: 400 })
        }
        event.title = title
        event.description = description
        await event.save({ session })
        return event
      }

      const values = validateEventInput(req.body, festival.firstDate)
      if (values.error) throw Object.assign(new Error(values.error), { statusCode: 400 })
      const candidate = { ...event.toObject(), ...values, published: event.published }
      const confirmedEntries = await Registration.countDocuments({ eventId: event._id, status: 'Confirmed' }).session(session)
      if (values.capacity < confirmedEntries) {
        throw Object.assign(new Error('Capacity cannot be reduced below the number of confirmed entries.'), {
          statusCode: 409,
          details: { confirmedEntries, requestedCapacity: values.capacity },
        })
      }
      event.registeredCount = confirmedEntries

      // Lock the shared venue document in the same transaction as the event
      // edit. Venue capacity reductions and allocations use this same lock,
      // preventing a concurrent edit from exceeding a newly reduced capacity.
      if (event.venueId) {
        const venue = await Venue.findOneAndUpdate(
          { _id: event.venueId },
          { $inc: { reservationVersion: 1 } },
          { new: true, session },
        )
        if (!venue) throw Object.assign(new Error('The allocated venue no longer exists.'), { statusCode: 409 })
        const requiredSeats = values.format === 'Workshop' ? values.capacity : 5 * values.capacity
        if (requiredSeats > venue.seats) {
          throw Object.assign(new Error('This change would exceed the allocated venue capacity.'), {
            statusCode: 409,
            details: { requiredSeats, venueSeats: venue.seats },
          })
        }
      }

      if (candidate.published && candidate.format === 'Competition') {
        // Published competitions share a global overlap constraint. Serialize
        // edits that can change an active competition's fee/window with the
        // same Festival document lock used by publish(), otherwise two edits
        // to separate events could both pass against the same snapshot.
        await Festival.updateOne({ _id: 'festival' }, { $inc: { publicationVersion: 1 } }, { session })
        const allEvents = await Event.find({}).session(session)
        if (!competitionRuleAllows(candidate, allEvents)) {
          throw Object.assign(new Error('Competition publication limit would be exceeded.'), { statusCode: 400 })
        }
      }

      Object.assign(event, values)
      await event.save({ session })
      return event
    })

    await updated.populate('ownerId', 'name')
    return res.json(eventPublic(updated, (await getFestival()).clock, true))
  } catch (error) {
    if (error.statusCode) return res.status(error.statusCode).json({ message: error.message, ...(error.details || {}) })
    if (error.code === 112 || error.errorLabels?.includes?.('TransientTransactionError')) {
      return res.status(409).json({ message: 'The event or venue changed concurrently. Refresh and retry.' })
    }
    throw error
  }
}

async function publish(req, res) {
  try {
    const result = await runTransaction(async (session) => {
      const event = await Event.findOne({ code: req.params.code }).session(session)
      if (!event) throw Object.assign(new Error('Event was not found.'), { statusCode: 404 })
      if (event.ownerId.toString() !== req.user.id) {
        throw Object.assign(new Error('Only the event owner can publish it.'), { statusCode: 403 })
      }
      if (event.cancelledAt) throw Object.assign(new Error('Cancelled events cannot be published.'), { statusCode: 409 })
      if (event.published) return { event, replay: true }

      const festival = await Festival.findById('festival').session(session)
      if (getEventState(event, festival.clock) !== 'Upcoming') {
        throw Object.assign(new Error('Publishing is allowed only before registration opens.'), { statusCode: 400 })
      }

      // Mongoose document properties are not reliably enumerable; use a plain
      // object so competition rules always receive the actual fee and dates.
      const candidate = { ...event.toObject(), published: true }
      const allEvents = await Event.find({}).session(session)
      if (candidate.format === 'Competition' && !competitionRuleAllows(candidate, allEvents)) {
        throw Object.assign(new Error('Competition publication limit would be exceeded.'), { statusCode: 400 })
      }

      event.published = true
      await event.save({ session })
      // Serialize all publication-limit checks on the shared Festival record.
      // This prevents two different events from concurrently exceeding a
      // publication constraint after reading the same pre-publication snapshot.
      await Festival.updateOne(
        { _id: 'festival' },
        { $set: { datesLocked: true }, $inc: { publicationVersion: 1 } },
        { session },
      )
      return { event, replay: false }
    })

    await result.event.populate('ownerId', 'name')
    return res.json({ ...eventPublic(result.event, (await getFestival()).clock, true), idempotentReplay: result.replay })
  } catch (error) {
    if (error.statusCode) return res.status(error.statusCode).json({ message: error.message })
    if (error.code === 112 || error.errorLabels?.includes?.('TransientTransactionError')) {
      return res.status(409).json({ message: 'The event or festival configuration changed concurrently. Refresh and retry.' })
    }
    throw error
  }
}

async function unpublish(req, res) {
  try {
    const result = await runTransaction(async (session) => {
      const event = await Event.findOne({ code: req.params.code }).session(session)
      if (!event) throw Object.assign(new Error('Event was not found.'), { statusCode: 404 })
      if (event.cancelledAt) throw Object.assign(new Error('Cancelled event records cannot be unpublished.'), { statusCode: 409 })
      if (event.ownerId.toString() !== req.user.id) {
        throw Object.assign(new Error('Only the event owner can unpublish it.'), { statusCode: 403 })
      }
      if (!event.published) return { event, replay: true }
      const festival = await Festival.findById('festival').session(session)
      if (getEventState(event, festival.clock) !== 'Upcoming') {
        throw Object.assign(new Error('Unpublishing is allowed only before registration opens.'), { statusCode: 400 })
      }
      event.published = false
      await event.save({ session })
      return { event, replay: false }
    })

    await result.event.populate('ownerId', 'name')
    return res.json({ ...eventPublic(result.event, (await getFestival()).clock, true), idempotentReplay: result.replay })
  } catch (error) {
    if (error.statusCode) return res.status(error.statusCode).json({ message: error.message })
    if (error.code === 112 || error.errorLabels?.includes?.('TransientTransactionError')) {
      return res.status(409).json({ message: 'The event or festival configuration changed concurrently. Refresh and retry.' })
    }
    throw error
  }
}

module.exports = {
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
  validateEventInput,
}
