const test = require('node:test')
const assert = require('node:assert/strict')
const { validSession, overlaps, teamQualifies, rankingFor, rankClaims, sortOpenEvents, calculateRefundEntitlement } = require('../utils/festivalRules')
const { competitionRuleAllows } = require('../utils/eventRules')

test('session windows are within festival hours and use hour or half-hour boundaries', () => {
  assert.equal(validSession(1, '09:00', '18:00', '2026-12-20'), true)
  assert.equal(validSession(3, '17:30', '18:00', '2026-12-20'), true)
  assert.equal(validSession(1, '09:15', '10:00', '2026-12-20'), false)
  assert.equal(validSession(1, '09:00', '09:00', '2026-12-20'), false)
  assert.equal(validSession(4, '09:00', '10:00', '2026-12-20'), false)
  assert.equal(validSession(1, '08:30', '10:00', '2026-12-20'), false)
})

test('session overlap allows back-to-back sessions', () => {
  assert.equal(overlaps('2026-12-20T09:00:00Z','2026-12-20T10:00:00Z','2026-12-20T10:00:00Z','2026-12-20T11:00:00Z'), false)
  assert.equal(overlaps('2026-12-20T09:00:00Z','2026-12-20T10:00:00Z','2026-12-20T09:30:00Z','2026-12-20T10:30:00Z'), true)
})

test('team eligibility counts captain once and rounds required 75 percent up', () => {
  assert.equal(teamQualifies(['captain','a','b','c'],'captain',['captain','a','b']), true)
  assert.equal(teamQualifies(['captain','a','b','c'],'captain',['captain','a']), false)
  assert.equal(teamQualifies(['a','b','c','d','e'],'a',['a','b','c']), false)
  assert.equal(teamQualifies(['a','b','c','d','e'],'a',['a','b','c','d']), true)
})

test('ranking weights criteria and tie-breaks by unrounded execution average', () => {
  const entries = [{_id:'one',submittedAt:'2026-01-01'}, {_id:'two',submittedAt:'2026-01-02'}]
  const evals = []
  for (const entry of entries) for (let i=0;i<3;i++) evals.push({entryId:entry._id,submitted:entry._id==='one'?{design:50,execution:100,impact:0}:{design:100,execution:0,impact:100}})
  const ranked=rankingFor(entries,evals)
  assert.equal(ranked[0].entryId,'one')
  assert.equal(ranked[0].total,55)
  assert.equal(ranked[1].total,55)
  assert.deepEqual(ranked.map(x=>x.rank),[1,2])
})



test('ranking uses exact weighted ties and original submission sequence before timestamp fallback', () => {
  const entries = [
    { _id: 'later', submittedAt: '2026-01-01T00:00:00.000Z', submissionSeq: 12 },
    { _id: 'earlier', submittedAt: '2026-01-01T00:00:00.000Z', submissionSeq: 11 },
  ]
  const evaluations = []
  const scores = {
    later: { design: 7, execution: 0, impact: 0 },
    earlier: { design: 0, execution: 0, impact: 4 },
  }
  for (const entry of entries) {
    for (let judge = 0; judge < 3; judge += 1) {
      evaluations.push({ entryId: entry._id, submitted: scores[entry._id] })
    }
  }
  const ranked = rankingFor(entries, evaluations)
  assert.equal(ranked[0].total, ranked[1].total)
  assert.equal(ranked[0].entryId, 'earlier')
})

test('competition publication limit counts overlapping events at the same fee', () => {
  const candidate = {
    code: 'NEW', format: 'Competition', fee: 100,
    opening: '2026-01-01T10:00:00Z', closing: '2026-01-01T12:00:00Z',
  }
  const existing = [
    { code: 'ONE', published: true, format: 'Competition', fee: 100, opening: '2026-01-01T09:00:00Z', closing: '2026-01-01T11:00:00Z' },
    { code: 'TWO', published: true, format: 'Competition', fee: 100, opening: '2026-01-01T11:00:00Z', closing: '2026-01-01T13:00:00Z' },
  ]
  assert.equal(competitionRuleAllows(candidate, existing), true)
  existing[1].opening = '2026-01-01T10:30:00Z'
  assert.equal(competitionRuleAllows(candidate, existing), false)
})

test('waiting claims prioritize C, then B, then A and preserve each division queue order', () => {
  const claims = [
    { entry: { divisionAtSubmission: 'A', waitSeq: 1 } },
    { entry: { divisionAtSubmission: 'B', waitSeq: 4 } },
    { entry: { divisionAtSubmission: 'C', waitSeq: 9 } },
    { entry: { divisionAtSubmission: 'C', waitSeq: 2 } },
  ]
  assert.deepEqual(rankClaims(claims).map((item) => item.entry.waitSeq), [2, 9, 4, 1])
})

test('open event settlement orders smaller entry capacity first, then ascending event code', () => {
  const events = [{ code: 'Z', capacity: 4 }, { code: 'B', capacity: 2 }, { code: 'A', capacity: 2 }]
  assert.deepEqual(sortOpenEvents(events).map((event) => event.code), ['A', 'B', 'Z'])
})

test('refund entitlement uses 60 percent for voluntary withdrawal and full verified amount for organizer withdrawal', () => {
  assert.equal(calculateRefundEntitlement(100, false), 60)
  assert.equal(calculateRefundEntitlement(100, true), 100)
  assert.equal(calculateRefundEntitlement(0, false), 0)
  assert.equal(calculateRefundEntitlement(1, false), 1)
})
