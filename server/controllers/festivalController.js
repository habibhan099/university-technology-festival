const Event = require('../models/Event')
const Festival = require('../models/Festival')
const { getFestival } = require('../models/store')
const { parsePakistanDate, parsePakistanDateTime, addDays, getFestivalEnd } = require('../utils/date')
const { processClockClosings, settleOpenEvents } = require('../services/registrationSettlement')
const { runTransaction } = require('../utils/transactions')

function publicFestival(festival) {
  const first = parsePakistanDate(festival.firstDate)
  const lastDate = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Karachi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(addDays(first, 2))
  return {
    title: festival.title,
    firstDate: festival.firstDate,
    lastDate,
    clock: festival.clock,
    datesLocked: festival.datesLocked,
  }
}

async function getFestivalDetails(req, res) {
  return res.json(publicFestival(await getFestival()))
}

async function config(req, res) {
  const title = String(req.body.title || '').trim()
  const firstDate = String(req.body.firstDate || '').trim()
  const clock = parsePakistanDateTime(req.body.clock)
  const first = parsePakistanDate(firstDate)

  if (!title || !first || !clock) {
    return res.status(400).json({ message: 'Festival title, first date, and initial clock are required.' })
  }
  const festival = await getFestival()
  if (festival.datesLocked && firstDate !== festival.firstDate) {
    return res.status(400).json({ message: 'Festival dates are locked after first publication.' })
  }
  if (clock.getTime() > getFestivalEnd(firstDate).getTime()) {
    return res.status(400).json({ message: 'The clock cannot be after the three-day festival.' })
  }

  const firstDateStart = first.getTime()
  const invalidEvent = await Event.exists({ closing: { $gte: new Date(firstDateStart) } })
  if (invalidEvent) {
    return res.status(400).json({ message: 'The festival date would invalidate an existing event.' })
  }

  festival.title = title
  if (!festival.datesLocked) {
    festival.firstDate = firstDate
    festival.clock = clock
  }
  await festival.save()
  return res.json(publicFestival(festival))
}

async function advanceClock(req, res) {
  const clock = parsePakistanDateTime(req.body.clock)
  if (!clock) {
    return res.status(400).json({ message: 'A valid clock is required.' })
  }

  let outcome
  try {
    outcome = await runTransaction(async (session) => {
      const current = await Festival.findById('festival').session(session)
      if (!current) throw Object.assign(new Error('Festival configuration was not found.'), { statusCode: 404 })

      const currentTime = new Date(current.clock).getTime()
      const requestedTime = clock.getTime()
      if (requestedTime < currentTime) {
        throw Object.assign(new Error('The clock can only advance to a later date and time.'), { statusCode: 400 })
      }
      if (requestedTime > getFestivalEnd(current.firstDate).getTime()) {
        throw Object.assign(new Error('The clock cannot be after the three-day festival.'), { statusCode: 400 })
      }

      const invalidEvent = await Event.findOne({
        closing: { $gte: parsePakistanDate(current.firstDate) },
      }).session(session)
      if (invalidEvent) {
        throw Object.assign(new Error('The clock change would invalidate an existing event.'), { statusCode: 400 })
      }

      if (requestedTime === currentTime) {
        throw Object.assign(new Error('The clock is already set to the requested date and time.'), { statusCode: 400 })
      }

      // Compare-and-set inside the transaction prevents two administrators from
      // overwriting one another with stale festival-clock reads.
      const updated = await Festival.findOneAndUpdate(
        { _id: 'festival', clock: current.clock },
        { $set: { clock } },
        { new: true, session },
      )
      if (!updated) {
        throw Object.assign(new Error('The festival clock changed concurrently. Refresh and retry.'), { statusCode: 409 })
      }
      return { festival: updated, previousClock: new Date(current.clock), replay: false }
    })
  } catch (error) {
    if (error.statusCode) return res.status(error.statusCode).json({ message: error.message })
    if (error.code === 112 || error.errorLabels?.includes?.('TransientTransactionError')) {
      return res.status(409).json({ message: 'The festival clock changed concurrently. Refresh and retry.' })
    }
    throw error
  }

  // Both workers are safe to retry: closing events are tracked as processed,
  // and settlement only promotes eligible claims while capacity remains.
  await processClockClosings(outcome.festival.clock, outcome.previousClock)
  await settleOpenEvents(outcome.festival.clock)
  return res.json(publicFestival(outcome.festival))
}

module.exports = { getFestival: getFestivalDetails, config, advanceClock }
