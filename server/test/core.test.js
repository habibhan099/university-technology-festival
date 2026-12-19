const test = require('node:test')
const assert = require('node:assert/strict')
const {
  parsePakistanDate,
  parsePakistanDateTime,
  getFestivalEnd,
} = require('../utils/date')
const { isValidEmail } = require('../utils/validation')
const { getEventState, competitionRuleAllows } = require('../utils/eventRules')
const { getRuntimeConfig } = require('../utils/runtimeConfig')
const { hashToken } = require('../utils/token')
const { getSecret, authorize } = require('../middleware/auth')
const { createLoginRateLimiter } = require('../middleware/loginRateLimiter')
const { validateRegistration } = require('../controllers/authController')
const { validateEventInput } = require('../controllers/eventController')
const { currentAllocation } = require('../controllers/festivalFeaturesController')
const Event = require('../models/Event')
const User = require('../models/User')

test('Pakistan date parsers reject impossible dates and times', () => {
  assert.equal(parsePakistanDate('2026-02-31'), null)
  assert.equal(parsePakistanDate('2024-02-29')?.toISOString(), '2024-02-28T19:00:00.000Z')
  assert.equal(parsePakistanDate('2025-02-29'), null)
  assert.equal(parsePakistanDateTime('2026-02-31T12:00'), null)
  assert.equal(parsePakistanDateTime('2026-12-19T24:00'), null)
  assert.equal(parsePakistanDateTime('2026-12-19T09:05')?.toISOString(), '2026-12-19T04:05:00.000Z')
})

test('festival duration ends at 23:59 PKT on its third day', () => {
  assert.equal(
    getFestivalEnd('2026-12-22').toISOString(),
    '2026-12-24T18:59:00.000Z',
  )
})

test('email validator accepts ordinary addresses and rejects malformed addresses', () => {
  assert.equal(isValidEmail('name+festival@example.edu'), true)
  for (const email of ['missing-at.example.edu', 'a@@example.edu', 'a..b@example.edu', 'a@-example.edu', 'a@example']) {
    assert.equal(isValidEmail(email), false, email)
  }
})

test('User model rejects invalid email addresses without connecting to MongoDB', async () => {
  const user = new User({
    name: 'Student',
    email: 'not-an-email',
    passwordHash: 'test-hash',
    role: 'Participant',
  })
  await assert.rejects(user.validate(), (error) => {
    assert.match(error.errors.email.message, /valid email/i)
    return true
  })
})

test('participant registration validation rejects invalid emails without creating users', () => {
  const valid = validateRegistration({
    name: 'Student',
    email: '  student@example.edu ',
    password: 'passphrase',
    university: 'Example University',
    academicDivision: 'A',
  })
  assert.equal(valid.email, 'student@example.edu')
  assert.match(validateRegistration({
    name: 'Student',
    email: 'bad-email',
    password: 'passphrase',
    university: 'Example University',
    academicDivision: 'A',
  }).error, /valid email/i)
})

test('event input validation rejects impossible event and festival dates', () => {
  const valid = {
    code: 'VALID1',
    title: 'Valid Event',
    description: 'A valid event description',
    format: 'Workshop',
    capacity: 10,
    fee: 0,
    opening: '2026-12-19T09:00',
    closing: '2026-12-20T09:00',
  }
  assert.equal(validateEventInput(valid, '2026-12-22').error, undefined)
  assert.match(validateEventInput({
    ...valid,
    opening: '2026-02-31T09:00',
  }, '2026-12-22').error, /opening/i)
  assert.match(validateEventInput(valid, '2026-02-31').error, /closing/i)
})

test('event state changes exactly at opening and closing', () => {
  const event = {
    opening: '2026-12-19T04:00:00.000Z',
    closing: '2026-12-19T05:00:00.000Z',
  }
  assert.equal(getEventState(event, '2026-12-19T03:59:59.999Z'), 'Upcoming')
  assert.equal(getEventState(event, '2026-12-19T04:00:00.000Z'), 'Open')
  assert.equal(getEventState(event, '2026-12-19T04:59:59.999Z'), 'Open')
  assert.equal(getEventState(event, '2026-12-19T05:00:00.000Z'), 'Closed')
})

test('competition overlap rule handles fee groups and touching windows', () => {
  const event = (code, opening, closing, fee = 500, published = true) => ({
    code,
    opening: new Date(opening),
    closing: new Date(closing),
    format: 'Competition',
    fee,
    published,
  })
  const first = event('ONE', '2026-12-19T00:00:00Z', '2026-12-19T01:00:00Z')
  const second = event('TWO', '2026-12-19T00:00:00Z', '2026-12-19T01:00:00Z')
  const existing = [first, second]

  assert.equal(competitionRuleAllows(
    event('THREE', '2026-12-19T00:00:00Z', '2026-12-19T01:00:00Z'),
    existing,
  ), false)
  assert.equal(competitionRuleAllows(
    event('TOUCHING', '2026-12-19T01:00:00Z', '2026-12-19T02:00:00Z'),
    existing,
  ), true)
  assert.equal(competitionRuleAllows(
    event('OTHERFEE', '2026-12-19T00:00:00Z', '2026-12-19T01:00:00Z', 600),
    existing,
  ), true)
  assert.equal(competitionRuleAllows(
    event('CANDIDATE', '2026-12-19T00:00:00Z', '2026-12-19T01:00:00Z'),
    [first, event('UNPUBLISHED', '2026-12-19T00:00:00Z', '2026-12-19T01:00:00Z', 500, false)],
  ), true)
})

test('authorization middleware denies missing roles and permits allowed roles', () => {
  const authorizeParticipant = authorize('Participant')
  const invoke = (user) => {
    let statusCode
    let responseBody
    let proceeded = false
    const response = {
      status(code) {
        statusCode = code
        return this
      },
      json(body) {
        responseBody = body
        return this
      },
    }
    authorizeParticipant({ user }, response, () => { proceeded = true })
    return { statusCode, responseBody, proceeded }
  }

  assert.equal(invoke({ role: 'Organizer' }).statusCode, 403)
  assert.equal(invoke({ role: 'Participant' }).proceeded, true)
})

test('allocation retrieval requires event ownership or administrator role', async () => {
  const originalFindOne = Event.findOne
  const ownerId = '507f1f77bcf86cd799439011'
  Event.findOne = () => ({
    populate() { return this },
    lean() {
      return Promise.resolve({
        code: 'OWNED',
        ownerId,
        venueId: null,
        festivalDay: 1,
        sessionStart: '09:00',
        sessionEnd: '10:00',
        scheduleVersion: 2,
      })
    },
  })

  const invoke = async (user) => {
    let statusCode = 200
    let body
    await currentAllocation(
      { params: { code: 'OWNED' }, user },
      {
        status(code) { statusCode = code; return this },
        json(value) { body = value; return this },
      },
    )
    return { statusCode, body }
  }

  try {
    assert.equal((await invoke({ _id: ownerId, role: 'Organizer' })).statusCode, 200)
    assert.equal((await invoke({ _id: '507f1f77bcf86cd799439012', role: 'Organizer' })).statusCode, 403)
    assert.equal((await invoke({ _id: '507f1f77bcf86cd799439012', role: 'Admin' })).statusCode, 200)
  } finally {
    Event.findOne = originalFindOne
  }
})

test('JWT secret has no fallback and production requires a strong secret', () => {
  const previous = process.env.JWT_SECRET
  try {
    delete process.env.JWT_SECRET
    assert.throws(() => getSecret(), /JWT_SECRET/)
    process.env.JWT_SECRET = 'short'
    assert.throws(() => getRuntimeConfig({
      NODE_ENV: 'production',
      JWT_SECRET: 'a'.repeat(32),
      FRONTEND_URL: 'https://festival.example',
    }), /strong, random secret/)
    const secret = 'abcdef0123456789'.repeat(2)
    assert.throws(() => getRuntimeConfig({
      NODE_ENV: 'production',
      JWT_SECRET: 'short',
      FRONTEND_URL: 'https://festival.example',
    }), /strong, random secret/)
    assert.throws(() => getRuntimeConfig({
      NODE_ENV: 'production',
      JWT_SECRET: secret,
    }), /FRONTEND_URL/)
    assert.deepEqual(getRuntimeConfig({
      NODE_ENV: 'production',
      JWT_SECRET: secret,
      FRONTEND_URL: 'https://festival.example/app',
    }), { corsOrigin: 'https://festival.example' })
    assert.deepEqual(getRuntimeConfig({
      NODE_ENV: 'production',
      JWT_SECRET: secret,
      VERCEL_PROJECT_PRODUCTION_URL: 'festival.example',
    }), { corsOrigin: 'https://festival.example' })
  } finally {
    if (previous === undefined) delete process.env.JWT_SECRET
    else process.env.JWT_SECRET = previous
  }
})

test('token revocation hashes are stable and do not expose the original token', () => {
  const token = 'example.jwt.token'
  assert.equal(hashToken(token), hashToken(token))
  assert.notEqual(hashToken(token), token)
  assert.equal(hashToken(token).length, 64)
})

test('login limiter blocks repeated failures and resets after its window', () => {
  let time = 1000
  const limiter = createLoginRateLimiter({ limit: 2, windowMs: 1000, now: () => time })
  const request = { ip: '192.0.2.1' }
  const invoke = () => {
    let statusCode
    let body
    let retryAfter
    let proceeded = false
    const response = {
      set(name, value) { if (name === 'Retry-After') retryAfter = value; return this },
      status(code) { statusCode = code; return this },
      json(value) { body = value; return this },
    }
    limiter.middleware(request, response, () => { proceeded = true })
    return { statusCode, body, retryAfter, proceeded }
  }

  assert.equal(invoke().proceeded, true)
  limiter.recordFailure(request.loginRateLimitKey)
  assert.equal(invoke().proceeded, true)
  limiter.recordFailure(request.loginRateLimitKey)
  assert.equal(invoke().statusCode, 429)
  time += 1001
  assert.equal(invoke().proceeded, true)
  limiter.clearFailures(request.loginRateLimitKey)
})

test('Express server exports a handler without connecting to MongoDB on import', () => {
  const mongoose = require('mongoose')
  const previousNodeEnv = process.env.NODE_ENV
  const previousJwtSecret = process.env.JWT_SECRET
  const originalConnect = mongoose.connect
  let connectCalled = false

  process.env.NODE_ENV = 'test'
  process.env.JWT_SECRET = 'test-secret'
  mongoose.connect = () => {
    connectCalled = true
    return Promise.resolve(mongoose)
  }

  try {
    const app = require('../server.js')
    assert.equal(typeof app, 'function')
    assert.equal(connectCalled, false)
  } finally {
    mongoose.connect = originalConnect
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV
    else process.env.NODE_ENV = previousNodeEnv
    if (previousJwtSecret === undefined) delete process.env.JWT_SECRET
    else process.env.JWT_SECRET = previousJwtSecret
  }
})

test('health endpoint responds without connecting to MongoDB', async () => {
  const http = require('node:http')
  const mongoose = require('mongoose')
  const previousNodeEnv = process.env.NODE_ENV
  const previousJwtSecret = process.env.JWT_SECRET
  const originalConnect = mongoose.connect
  let connectCalled = false
  let server

  process.env.NODE_ENV = 'test'
  process.env.JWT_SECRET = 'test-secret'
  mongoose.connect = () => {
    connectCalled = true
    return Promise.resolve(mongoose)
  }

  try {
    const app = require('../server.js')
    server = http.createServer(app)
    await new Promise((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', resolve)
    })

    const address = server.address()
    assert.ok(address && typeof address === 'object')
    const request = (path) => new Promise((resolve, reject) => {
      http.get({ host: '127.0.0.1', port: address.port, path }, (result) => {
        let body = ''
        result.setEncoding('utf8')
        result.on('data', (chunk) => { body += chunk })
        result.on('end', () => resolve({ statusCode: result.statusCode, body }))
      }).on('error', reject)
    })

    for (const path of ['/health', '/api/health']) {
      const response = await request(path)
      assert.equal(response.statusCode, 200)
      assert.deepEqual(JSON.parse(response.body), { status: 'ok' })
    }
    assert.equal(connectCalled, false)
  } finally {
    if (server && server.listening) {
      await new Promise((resolve) => server.close(resolve))
    }
    mongoose.connect = originalConnect
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV
    else process.env.NODE_ENV = previousNodeEnv
    if (previousJwtSecret === undefined) delete process.env.JWT_SECRET
    else process.env.JWT_SECRET = previousJwtSecret
  }
})
