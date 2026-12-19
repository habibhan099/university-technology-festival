function roundHalfUp(value) {
  return Math.floor(Number(value) + 0.5)
}

function isOpen(event, clock) {
  if (event.cancelledAt) return false
  const now = new Date(clock).getTime()
  return now >= new Date(event.opening).getTime() && now < new Date(event.closing).getTime()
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

function timeMinutes(value) {
  const [hours, minutes] = String(value).split(':').map(Number)
  return hours * 60 + minutes
}

function validSession(day, start, end, firstDate) {
  if (!Number.isInteger(Number(day)) || Number(day) < 1 || Number(day) > 3) return false
  if (!/^([01]\d|2[0-3]):(00|30)$/.test(start || '') || !/^([01]\d|2[0-3]):(00|30)$/.test(end || '')) return false
  return timeMinutes(start) >= 540 && timeMinutes(end) <= 1080 && timeMinutes(start) < timeMinutes(end) && Boolean(firstDate)
}

function overlaps(aStart, aEnd, bStart, bEnd) {
  return new Date(aStart).getTime() < new Date(bEnd).getTime() &&
    new Date(bStart).getTime() < new Date(aEnd).getTime()
}

function teamQualifies(roster, captain, present) {
  const members = new Set((roster || []).map(String))
  if (captain) members.add(String(captain))
  const attendees = new Set((present || []).map(String))
  return Boolean(captain && attendees.has(String(captain)) &&
    [...members].filter((id) => attendees.has(id)).length >= Math.ceil(members.size * 0.75))
}

function rankingKey(row) {
  // Averages are either thirds (the mean of three whole judge scores) or
  // whole certified appeal scores. Multiplying each average by three yields
  // an integer, allowing exact comparison of weighted totals without
  // floating-point tie-break errors.
  const design = Math.round(Number(row.design || 0) * 3)
  const execution = Math.round(Number(row.execution || 0) * 3)
  const impact = Math.round(Number(row.impact || 0) * 3)
  return { totalNumerator: 12 * design + 27 * execution + 21 * impact, executionNumerator: execution }
}

function sortRanking(rows) {
  return [...rows].sort((a, b) => {
    const aKey = rankingKey(a)
    const bKey = rankingKey(b)
    const scoreOrder = bKey.totalNumerator - aKey.totalNumerator
    if (scoreOrder) return scoreOrder
    const executionOrder = bKey.executionNumerator - aKey.executionNumerator
    if (executionOrder) return executionOrder
    const aSeq = Number(a.submissionSeq)
    const bSeq = Number(b.submissionSeq)
    if (Number.isFinite(aSeq) && Number.isFinite(bSeq) && aSeq !== bSeq) return aSeq - bSeq
    const timeOrder = new Date(a.submittedAt).getTime() - new Date(b.submittedAt).getTime()
    if (timeOrder) return timeOrder
    return String(a.entryId || '').localeCompare(String(b.entryId || ''))
  })
}

function rankingFor(entries, evaluations) {
  const rows = []
  for (const entry of entries) {
    const current = evaluations.filter((item) =>
      String(item.entryId) === String(entry._id) && item.submitted)
    if (current.length !== 3) continue
    const average = (criterion) => current.reduce((total, item) => total + item.submitted[criterion], 0) / 3
    const design = average('design')
    const execution = average('execution')
    const impact = average('impact')
    const key = rankingKey({ design, execution, impact })
    rows.push({
      entryId: entry._id,
      team: entry.teamId?.name || 'Team entry',
      design,
      execution,
      impact,
      total: key.totalNumerator / 180,
      submittedAt: entry.submittedAt,
      submissionSeq: entry.submissionSeq ?? null,
    })
  }
  return sortRanking(rows).map((row, index) => ({ ...row, rank: index + 1 }))
}

function rankClaims(claims) {
  const priority = { C: 0, B: 1, A: 2 }
  return [...claims].sort((a, b) =>
    (priority[a.entry.divisionAtSubmission || 'A'] ?? 2) - (priority[b.entry.divisionAtSubmission || 'A'] ?? 2) ||
    Number(a.entry.waitSeq || 0) - Number(b.entry.waitSeq || 0))
}

function sortOpenEvents(events) {
  return [...events].sort((a, b) => a.capacity - b.capacity ||
    (a.code < b.code ? -1 : a.code > b.code ? 1 : 0))
}

function calculateRefundEntitlement(verifiedAmount, organizerWithdrawal = false) {
  return roundHalfUp(Number(verifiedAmount || 0) * (organizerWithdrawal ? 1 : 0.6))
}

module.exports = {
  roundHalfUp,
  validSession,
  overlaps,
  teamQualifies,
  rankingFor,
  rankingKey,
  sortRanking,
  rankClaims,
  sortOpenEvents,
  calculateRefundEntitlement,
  isOpen,
  closingEventsForClock,
}
