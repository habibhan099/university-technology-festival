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
  const festival = await getFestival()
  const current = new Date(festival.clock).getTime()
  if (clock.getTime() <= current) {
    return res.status(400).json({ message: 'The clock can only advance to a later date and time.' })
  }
  if (clock.getTime() > getFestivalEnd(festival.firstDate).getTime()) {
    return res.status(400).json({ message: 'The clock cannot be after the three-day festival.' })
  }

  const invalidEvent = await Event.exists({
    closing: { $gte: parsePakistanDate(festival.firstDate) },
  })
  if (invalidEvent) {
    return res.status(400).json({ message: 'The clock change would invalidate an existing event.' })
  }

  const previousClock = new Date(festival.clock)
  await runTransaction(async (session) => {
    const current = await getFestival()
    if (clock.getTime() <= new Date(current.clock).getTime()) return
    await Festival.updateOne({ _id: 'festival' }, { $set: { clock } }, { session })
  })
  festival.clock = clock
  await processClockClosings(clock, previousClock)
  await settleOpenEvents(clock)
  return res.json(publicFestival(festival))
}

module.exports = { getFestival: getFestivalDetails, config, advanceClock }
