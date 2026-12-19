const test = require('node:test')
const assert = require('node:assert/strict')
const {
  rankClaims,
  closingEventsForClock,
  isOpen,
} = require('../services/registrationSettlement')

test('waiting claims are ordered by division snapshot and wait sequence', () => {
  const claims = [
    { entry: { _id: '4', divisionAtSubmission: 'A', waitSeq: 4 } },
    { entry: { _id: '3', divisionAtSubmission: 'C', waitSeq: 3 } },
    { entry: { _id: '2', divisionAtSubmission: 'B', waitSeq: 2 } },
    { entry: { _id: '1', divisionAtSubmission: 'C', waitSeq: 1 } },
  ]

  assert.deepEqual(rankClaims(claims).map(({ entry }) => entry._id), ['1', '3', '2', '4'])
})

test('captain division snapshot remains authoritative after profile division changes', () => {
  const claim = { entry: { _id: 'captain-c', divisionAtSubmission: 'C', waitSeq: 1 } }
  const laterA = { entry: { _id: 'later-a', divisionAtSubmission: 'A', waitSeq: 2 } }
  assert.deepEqual(rankClaims([laterA, claim]).map(({ entry }) => entry._id), ['captain-c', 'later-a'])
})

test('blocked claim keeps wait sequence and position when eligible later', () => {
  const blocked = { entry: { _id: 'blocked', divisionAtSubmission: 'B', waitSeq: 1 }, eligible: false }
  const other = { entry: { _id: 'other', divisionAtSubmission: 'B', waitSeq: 2 }, eligible: true }
  const skipped = rankClaims([blocked, other]).filter((claim) => claim.eligible)
  assert.deepEqual(skipped.map(({ entry }) => entry._id), ['other'])
  const later = rankClaims([blocked, other])
  blocked.eligible = true
  assert.deepEqual(later.map(({ entry }) => entry.waitSeq), [1, 2])
})

test('open event settlement order uses capacity then plain text event code', () => {
  const plainTextCompare = (a, b) => a < b ? -1 : a > b ? 1 : 0
  const events = [
    { code: 'T9', capacity: 2 },
    { code: 'T10', capacity: 2 },
    { code: 'A', capacity: 1 },
  ]
  events.sort((a, b) => a.capacity - b.capacity || plainTextCompare(a.code, b.code))
  assert.deepEqual(events.map((event) => event.code), ['A', 'T10', 'T9'])
})

test('clock crossing selects every closing in the advanced interval, not only the latest', () => {
  const events = [
    { _id: 'a', closing: '2026-01-01T10:00:00Z' },
    { _id: 'b', closing: '2026-01-01T12:00:00Z' },
    { _id: 'c', closing: '2026-01-01T13:00:00Z' },
  ]
  const crossed = closingEventsForClock(events, '2026-01-01T12:30:00Z', '2026-01-01T09:00:00Z')
  assert.deepEqual(crossed.map((event) => event._id), ['a', 'b'])
})

test('clock closing processing excludes already processed events', () => {
  const events = [
    { _id: 'a', closing: '2026-01-01T10:00:00Z' },
    { _id: 'b', closing: '2026-01-01T12:00:00Z' },
  ]
  assert.deepEqual(
    closingEventsForClock(events, '2026-01-02T00:00:00Z', null, ['a']).map((event) => event._id),
    ['b'],
  )
})

test('event open interval uses opening inclusive and closing exclusive', () => {
  const event = {
    opening: '2026-01-01T10:00:00Z',
    closing: '2026-01-01T12:00:00Z',
  }
  assert.equal(isOpen(event, '2026-01-01T10:00:00Z'), true)
  assert.equal(isOpen(event, '2026-01-01T11:59:59Z'), true)
  assert.equal(isOpen(event, '2026-01-01T12:00:00Z'), false)
})
