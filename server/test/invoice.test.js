const test = require('node:test')
const assert = require('node:assert/strict')
const { invoiceFor, roundHalfUp } = require('../utils/invoice')

test('invoice applies 25 percent only strictly before registration midpoint', () => {
  const event = { fee: 101, opening: '2026-01-01T00:00:00Z', closing: '2026-01-03T00:00:00Z' }
  assert.deepEqual(invoiceFor(event, '2026-01-01T23:59:59Z').discountPercent, 25)
  assert.equal(invoiceFor(event, '2026-01-02T00:00:00Z').discountPercent, 0)
  assert.equal(invoiceFor(event, '2026-01-02T00:00:00Z').charge, 101)
})

test('invoice charge and refund rounding use halves up', () => {
  const event = { fee: 2, opening: '2026-01-01T00:00:00Z', closing: '2026-01-03T00:00:00Z' }
  assert.equal(invoiceFor(event, '2026-01-01T12:00:00Z').charge, 2)
  assert.equal(roundHalfUp(30.5), 31)
  assert.equal(roundHalfUp(30.49), 30)
})
