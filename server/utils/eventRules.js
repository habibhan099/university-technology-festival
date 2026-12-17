function getEventState(event, clock) {
  const now = new Date(clock).getTime()
  const opening = new Date(event.opening).getTime()
  const closing = new Date(event.closing).getTime()
  if (now < opening) return 'Upcoming'
  if (now >= closing) return 'Closed'
  return 'Open'
}

function competitionRuleAllows(candidate, events) {
  const intervals = events
    .filter((event) =>
      event.published &&
      event.format === 'Competition' &&
      Number(event.fee) === Number(candidate.fee) &&
      event.code !== candidate.code,
    )
    .map((event) => ({
      opening: new Date(event.opening).getTime(),
      closing: new Date(event.closing).getTime(),
    }))

  intervals.push({
    opening: new Date(candidate.opening).getTime(),
    closing: new Date(candidate.closing).getTime(),
  })

  const changes = []
  intervals.forEach((interval) => {
    changes.push([interval.opening, 1])
    changes.push([interval.closing, -1])
  })
  changes.sort((a, b) => a[0] - b[0] || a[1] - b[1])

  let active = 0
  for (const [, change] of changes) {
    active += change
    if (active > 2) return false
  }
  return true
}

module.exports = { getEventState, competitionRuleAllows }
