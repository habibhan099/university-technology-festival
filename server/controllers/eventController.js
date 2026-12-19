const mongoose = require('mongoose')
const Event = require('../models/Event')
const Festival = require('../models/Festival')
const Registration = require('../models/Registration')
const ParticipantAllowance = require('../models/ParticipantAllowance')
const { getFestival } = require('../models/store')
const { parsePakistanDate, parsePakistanDateTime } = require('../utils/date')
const { getEventState, competitionRuleAllows } = require('../utils/eventRules')

function eventPublic(event, clock, includePublished = false) {
  const registeredCount = event.registeredCount || 0
  return {
    code: event.code,
    title: event.title,
    description: event.description,
    format: event.format,
    capacity: event.capacity,
    registeredCount,
    availableSeats: Math.max(0, event.capacity - registeredCount),
    fee: event.fee,
    opening: event.opening,
    closing: event.closing,
    organizerName: event.ownerId?.name || '',
    state: getEventState(event, clock),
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
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > 30) {
    return { error: 'Capacity must be a whole number from 1 to 30.' }
  }
  if (!Number.isInteger(fee) || fee < 0 || fee > 6500) {
    return { error: 'Fee must be a whole number from PKR 0 to PKR 6500.' }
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
  return Event.find({ published: true }).populate('ownerId', 'name').lean()
}

function catalogQuery(query) {
  const search = String(query.search || '').trim().toLowerCase()
  const format = String(query.format || '')
  const state = String(query.state || '')
  const sort = String(query.sort || 'default')
  const page = Number.parseInt(query.page || '1', 10)

  if (format && !['Workshop', 'Competition'].includes(format)) {
    return { error: 'Invalid format filter.' }
  }
  if (state && !['Upcoming', 'Open', 'Closed'].includes(state)) {
    return { error: 'Invalid state filter.' }
  }
  if (!['default', 'fee-asc', 'fee-desc', 'closing-asc', 'closing-desc'].includes(sort)) {
    return { error: 'Invalid sort option.' }
  }
  if (!Number.isInteger(page) || page < 1) {
    return { error: 'Invalid page.' }
  }
  return { search, format, state, sort, page }
}

function sortCatalog(events, sort) {
  const stateRank = { Closed: 0, Upcoming: 1, Open: 2 }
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
    state: getEventState(event, festival.clock),
  }))
  events = events.filter((event) =>
    (!filters.search || event.title.toLowerCase().includes(filters.search)) &&
    (!filters.format || event.format === filters.format) &&
    (!filters.state || event.state === filters.state),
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
    .filter((event) => new Date(event.closing).getTime() > clock)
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
    .filter((event) => getEventState(event, festival.clock) === 'Open')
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

  const counts = { Draft: 0, Upcoming: 0, Open: 0, Closed: 0 }
  ownedEvents.forEach((event) => {
    if (!event.published) counts.Draft += 1
    else counts[getEventState(event, festival.clock)] += 1
  })
  return res.json({ events, counts })
}

async function allEvents(req, res) {
  const festival = await getFestival()
  const events = await Event.find({}).populate('ownerId', 'name')
  const counts = { Draft: 0, Upcoming: 0, Open: 0, Closed: 0 }
  events.forEach((event) => {
    if (event.published) counts[getEventState(event, festival.clock)] += 1
    else counts.Draft += 1
  })
  return res.json({
    events: events.map((event) => eventPublic(event, festival.clock, true)),
    counts,
  })
}

async function getEvent(req, res) {
  const event = await Event.findOne({ code: req.params.code }).populate('ownerId', 'name')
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
  const allowanceRecord = req.user?.role === 'Participant'
    ? await ParticipantAllowance.findOne({ userId: req.user._id })
    : null
  const allowance = allowanceRecord
    ? allowanceRecord.confirmedCount
    : await Registration.countDocuments({ status: 'Confirmed', roster: req.user._id })
  return res.json({
    ...eventPublic(event, festival.clock, true),
    vacancies: Math.max(0, event.capacity - occupied),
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
      if (getEventState(event, festival.clock) !== 'Open') {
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
  const event = await Event.findOne({ code: req.params.code })
  if (!event) return res.status(404).json({ message: 'Event was not found.' })
  if (event.ownerId.toString() !== req.user.id) {
    return res.status(403).json({ message: 'Only the event owner can edit it.' })
  }
  if (String(req.body.code || '') !== event.code) {
    return res.status(400).json({ message: 'Event code is immutable.' })
  }

  const festival = await getFestival()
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
      opening?.toISOString() === event.opening &&
      closing?.toISOString() === event.closing
    if (!title || !description || !unchanged) {
      return res.status(400).json({ message: 'Only title and description can be edited after registration opens.' })
    }
    event.title = title
    event.description = description
    await event.save()
    await event.populate('ownerId', 'name')
    return res.json(eventPublic(event, festival.clock, true))
  }

  const values = validateEventInput(req.body, festival.firstDate)
  if (values.error) return res.status(400).json({ message: values.error })
  const candidate = { ...event, ...values, published: event.published }
  const allEvents = await Event.find({})
  if (candidate.published && candidate.format === 'Competition' &&
      !competitionRuleAllows(candidate, allEvents)) {
    return res.status(400).json({ message: 'Competition publication limit would be exceeded.' })
  }

  Object.assign(event, values)
  await event.save()
  await event.populate('ownerId', 'name')
  return res.json(eventPublic(event, festival.clock, true))
}

async function publish(req, res) {
  const event = await Event.findOne({ code: req.params.code })
  if (!event) return res.status(404).json({ message: 'Event was not found.' })
  if (event.ownerId.toString() !== req.user.id) {
    return res.status(403).json({ message: 'Only the event owner can publish it.' })
  }
  if (event.published) return res.status(400).json({ message: 'Event is already published.' })
  const festival = await getFestival()
  if (getEventState(event, festival.clock) !== 'Upcoming') {
    return res.status(400).json({ message: 'Publishing is allowed only before registration opens.' })
  }

  const candidate = { ...event, published: true }
  const allEvents = await Event.find({})
  if (candidate.format === 'Competition' &&
      !competitionRuleAllows(candidate, allEvents)) {
    return res.status(400).json({ message: 'Competition publication limit would be exceeded.' })
  }

  event.published = true
  festival.datesLocked = true
  await Promise.all([event.save(), festival.save()])
  await event.populate('ownerId', 'name')
  return res.json(eventPublic(event, festival.clock, true))
}

async function unpublish(req, res) {
  const event = await Event.findOne({ code: req.params.code })
  if (!event) return res.status(404).json({ message: 'Event was not found.' })
  if (event.ownerId.toString() !== req.user.id) {
    return res.status(403).json({ message: 'Only the event owner can unpublish it.' })
  }
  if (!event.published) return res.status(400).json({ message: 'Event is already a draft.' })
  const festival = await getFestival()
  if (getEventState(event, festival.clock) !== 'Upcoming') {
    return res.status(400).json({ message: 'Unpublishing is allowed only before registration opens.' })
  }
  event.published = false
  await event.save()
  await event.populate('ownerId', 'name')
  return res.json(eventPublic(event, festival.clock, true))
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
