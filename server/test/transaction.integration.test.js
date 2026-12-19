const test = require('node:test')
const assert = require('node:assert/strict')
const mongoose = require('mongoose')

process.env.MONGOMS_VERSION = '8.0.12'
process.env.JWT_SECRET = process.env.JWT_SECRET || 'p36-integration-test-secret-32bytes'
const { MongoMemoryReplSet } = require('mongodb-memory-server')
const Event = require('../models/Event')
const Festival = require('../models/Festival')
const Registration = require('../models/Registration')
const Notification = require('../models/Notification')
const Team = require('../models/Team')
const Invitation = require('../models/Invitation')
const ParticipantAllowance = require('../models/ParticipantAllowance')
const EntryMember = require('../models/EntryMember')
const TeamMembership = require('../models/TeamMembership')
const WaitSequence = require('../models/WaitSequence')
const User = require('../models/User')
const RevokedToken = require('../models/RevokedToken')
const { signIn: authSignIn, logout: authLogout } = require('../controllers/authController')
const { advanceClock } = require('../controllers/festivalController')
const { getEvent } = require('../controllers/eventController')
const { authorize } = require('../middleware/auth')
const { ownerEventRegistrations } = require('../controllers/registrationController')
const { settleOpenEvents } = require('../services/registrationSettlement')
const {
  registerWorkshop,
  submitTeam,
  participantEntries,
  withdrawEntry,
  notifications,
  markNotificationRead,
  respondInvitation,
  revokeInvitation,
  inviteMember,
  createTeam,
  leaveTeam,
  transferCaptain,
} = require('../controllers/registrationController')

let replSet

async function response() {
  return {
    statusCode: 200,
    body: undefined,
    status(code) {
      this.statusCode = code
      return this
    },
    json(body) {
      this.body = body
      return this
    },
  }
}

test('workshop registration transaction rolls back invalid close and duplicate requests', { timeout: 180000 }, async (t) => {
  replSet = await MongoMemoryReplSet.create({
    instanceOpts: [{ launchTimeout: 120000 }],
    replSet: { count: 1, storageEngine: 'wiredTiger' },
  })
  await mongoose.connect(replSet.getUri())
  await Promise.all([
    Registration.init(),
    Notification.init(),
  ])

  t.after(async () => {
    await mongoose.disconnect()
    await replSet.stop()
  })

  const ownerId = new mongoose.Types.ObjectId()
  const participantId = new mongoose.Types.ObjectId()
  const event = await Event.create({
    code: 'W1',
    title: 'Workshop',
    description: 'Test workshop',
    format: 'Workshop',
    capacity: 2,
    fee: 0,
    opening: new Date('2025-01-01T00:00:00Z'),
    closing: new Date('2027-01-01T00:00:00Z'),
    registeredCount: 0,
    published: true,
    ownerId,
  })
  await Festival.create({
    _id: 'festival',
    title: 'Festival',
    firstDate: '2026-01-01',
    clock: new Date('2026-01-01T00:00:00Z'),
  })

  const res = await response()
  await registerWorkshop(
    { params: { code: event.code }, user: { _id: participantId } },
    res,
  )
  assert.equal(res.statusCode, 201)
  assert.equal(await Registration.countDocuments({ eventId: event._id }), 1)
  assert.equal(await Notification.countDocuments({ entryId: res.body.entry._id }), 1)

  const duplicateRes = await response()
  await registerWorkshop(
    { params: { code: event.code }, user: { _id: participantId } },
    duplicateRes,
  )
  assert.equal(duplicateRes.statusCode, 409)
  assert.equal(await Registration.countDocuments({ eventId: event._id }), 1)
  assert.equal(await Notification.countDocuments({ entryId: res.body.entry._id }), 1)

  await Festival.updateOne({ _id: 'festival' }, { $set: { clock: new Date('2027-01-02T00:00:00Z') } })
  const closedRes = await response()
  const otherParticipantId = new mongoose.Types.ObjectId()
  await registerWorkshop(
    { params: { code: event.code }, user: { _id: otherParticipantId } },
    closedRes,
  )
  assert.equal(closedRes.statusCode, 400)
  assert.equal(await Registration.countDocuments({ eventId: event._id }), 1)
  assert.equal(await Notification.countDocuments({ eventId: event._id }), 1)
})

test('mid-transaction failure rolls back team submission and notices', { timeout: 180000 }, async (t) => {
  replSet = await MongoMemoryReplSet.create({
    instanceOpts: [{ launchTimeout: 120000 }],
    replSet: { count: 1, storageEngine: 'wiredTiger' },
  })
  await mongoose.connect(replSet.getUri())
  t.after(async () => {
    await mongoose.disconnect()
    await replSet.stop()
  })
  await Promise.all([Registration.init(), Notification.init(), Team.init()])

  const ownerId = new mongoose.Types.ObjectId()
  const captainId = new mongoose.Types.ObjectId()
  const memberIds = [captainId, new mongoose.Types.ObjectId(), new mongoose.Types.ObjectId()]
  const event = await Event.create({
    code: 'C1', title: 'Competition', description: 'Test', format: 'Competition',
    capacity: 5, fee: 0, opening: new Date('2025-01-01T00:00:00Z'),
    closing: new Date('2027-01-01T00:00:00Z'), published: true, ownerId,
  })
  await Festival.create({ _id: 'festival', title: 'Festival', firstDate: '2026-01-01', clock: new Date('2026-01-01T00:00:00Z') })
  const team = await Team.create({ name: 'Rollback Team', eventId: event._id, captainId, memberIds })
  const originalCreate = Notification.create
  Notification.create = async () => { throw new Error('mid-transaction notice failure') }
  const res = await response()
  try {
    await submitTeam({ params: { teamId: team._id }, user: { _id: captainId } }, res)
  } catch {
  } finally {
    Notification.create = originalCreate
  }
  assert.equal(await Registration.countDocuments({ teamId: team._id }), 0)
  assert.equal(await Notification.countDocuments({}), 0)
  const unchangedTeam = await Team.findById(team._id)
  assert.equal(unchangedTeam.status, 'Open')
})

test('rejected wrapped team and invitation actions change nothing', { timeout: 180000 }, async (t) => {
  replSet = await MongoMemoryReplSet.create({
    instanceOpts: [{ launchTimeout: 120000 }],
    replSet: { count: 1, storageEngine: 'wiredTiger' },
  })
  await mongoose.connect(replSet.getUri())
  t.after(async () => {
    await mongoose.disconnect()
    await replSet.stop()
  })
  await Promise.all([Registration.init(), Notification.init(), Team.init(), Invitation.init()])
  const ownerId = new mongoose.Types.ObjectId()
  const captainId = new mongoose.Types.ObjectId()
  const strangerId = new mongoose.Types.ObjectId()
  const recipientId = new mongoose.Types.ObjectId()
  const event = await Event.create({
    code: 'C2', title: 'Competition', description: 'Test', format: 'Competition',
    capacity: 5, fee: 0, opening: new Date('2025-01-01T00:00:00Z'),
    closing: new Date('2027-01-01T00:00:00Z'), published: true, ownerId,
  })
  await Festival.create({ _id: 'festival', title: 'Festival', firstDate: '2026-01-01', clock: new Date('2026-01-01T00:00:00Z') })
  const team = await Team.create({ name: 'Rejected Team', eventId: event._id, captainId, memberIds: [captainId, recipientId, new mongoose.Types.ObjectId()] })
  const invitation = await Invitation.create({ eventId: event._id, teamId: team._id, senderId: captainId, recipientId, status: 'Pending' })
  const beforeRegistrations = await Registration.countDocuments({})
  const beforeNotifications = await Notification.countDocuments({})

  await submitTeam({ params: { teamId: team._id }, user: { _id: strangerId } }, await response())
  await revokeInvitation({ params: { invitationId: invitation._id }, user: { _id: strangerId } }, await response())
  await respondInvitation({ params: { invitationId: invitation._id }, user: { _id: strangerId }, body: { accept: true } }, await response())
  await leaveTeam({ params: { teamId: team._id }, user: { _id: strangerId } }, await response())
  await transferCaptain({ params: { teamId: team._id }, user: { _id: strangerId }, body: { memberId: recipientId } }, await response())
  await withdrawEntry({ params: { entryId: new mongoose.Types.ObjectId() }, user: { _id: strangerId }, body: {} }, await response())

  assert.equal(await Registration.countDocuments({}), beforeRegistrations)
  assert.equal(await Notification.countDocuments({}), beforeNotifications)
  assert.equal((await Team.findById(team._id)).status, 'Open')
  assert.equal((await Invitation.findById(invitation._id)).status, 'Pending')
})

test('capacity and allowance concurrency for parallel workshop requests', { timeout: 180000 }, async (t) => {
  replSet = await MongoMemoryReplSet.create({
    instanceOpts: [{ launchTimeout: 120000 }],
    replSet: { count: 1, storageEngine: 'wiredTiger' },
  })
  await mongoose.connect(replSet.getUri())
  t.after(async () => {
    await mongoose.disconnect()
    await replSet.stop()
  })
  await Promise.all([Event.init(), Festival.init(), Registration.init(), Notification.init(), ParticipantAllowance.init()])
  await Festival.create({ _id: 'festival', title: 'Festival', firstDate: '2026-01-01', clock: new Date('2026-01-01T00:00:00Z') })
  const ownerId = new mongoose.Types.ObjectId()
  const event = await Event.create({
    code: 'C20', title: 'One Seat', description: 'Test', format: 'Workshop',
    capacity: 1, fee: 0, opening: new Date('2025-01-01T00:00:00Z'),
    closing: new Date('2027-01-01T00:00:00Z'), registeredCount: 0, published: true, ownerId,
  })
  const participantIds = Array.from({ length: 20 }, () => new mongoose.Types.ObjectId())
  const results = await Promise.all(participantIds.map(async (participantId) => {
    const res = await response()
    await registerWorkshop({ params: { code: event.code }, user: { _id: participantId } }, res)
    return res.statusCode
  }))
  assert.equal(results.filter((status) => status === 201).length, 20)
  const confirmed = await Registration.countDocuments({ eventId: event._id, status: 'Confirmed' })
  assert.equal(confirmed, 1)
  const waiting = await Registration.countDocuments({ eventId: event._id, status: 'Waiting' })
  assert.equal(waiting, 19)
  assert.equal((await Event.findById(event._id)).registeredCount, 1)
})

test('allowance limit declines free seat and waiting remains allowed when full', { timeout: 180000 }, async (t) => {
  replSet = await MongoMemoryReplSet.create({
    instanceOpts: [{ launchTimeout: 120000 }],
    replSet: { count: 1, storageEngine: 'wiredTiger' },
  })
  await mongoose.connect(replSet.getUri())
  t.after(async () => {
    await mongoose.disconnect()
    await replSet.stop()
  })
  await Promise.all([Event.init(), Festival.init(), Registration.init(), Notification.init(), ParticipantAllowance.init()])
  await Festival.create({ _id: 'festival', title: 'Festival', firstDate: '2026-01-01', clock: new Date('2026-01-01T00:00:00Z') })
  const ownerId = new mongoose.Types.ObjectId()
  const participantId = new mongoose.Types.ObjectId()
  await ParticipantAllowance.create({ userId: participantId, confirmedCount: 5 })
  const freeEvent = await Event.create({
    code: 'FREE', title: 'Free', description: 'Test', format: 'Workshop',
    capacity: 1, fee: 0, opening: new Date('2025-01-01T00:00:00Z'),
    closing: new Date('2027-01-01T00:00:00Z'), registeredCount: 0, published: true, ownerId,
  })
  const freeRes = await response()
  await registerWorkshop({ params: { code: freeEvent.code }, user: { _id: participantId } }, freeRes)
  assert.equal(freeRes.statusCode, 409)
  assert.equal(await Registration.countDocuments({ eventId: freeEvent._id }), 0)

  const fullEvent = await Event.create({
    code: 'FULL', title: 'Full', description: 'Test', format: 'Workshop',
    capacity: 1, fee: 0, opening: new Date('2025-01-01T00:00:00Z'),
    closing: new Date('2027-01-01T00:00:00Z'), registeredCount: 1, published: true, ownerId,
  })
  await Registration.create({
    eventId: fullEvent._id, participantId: new mongoose.Types.ObjectId(), roster: [new mongoose.Types.ObjectId()],
    type: 'Individual', status: 'Confirmed', submittedAt: new Date(), paymentStatus: 'NotRequired',
  })
  const fullRes = await response()
  await registerWorkshop({ params: { code: fullEvent.code }, user: { _id: participantId } }, fullRes)
  assert.equal(fullRes.statusCode, 201)
  const waiting = await Registration.findOne({ eventId: fullEvent._id, participantId })
  assert.equal(waiting.status, 'Waiting')
})

test('simultaneous teams sharing a member cannot exceed allowance', { timeout: 180000 }, async (t) => {
  replSet = await MongoMemoryReplSet.create({
    instanceOpts: [{ launchTimeout: 120000 }],
    replSet: { count: 1, storageEngine: 'wiredTiger' },
  })
  await mongoose.connect(replSet.getUri())
  t.after(async () => {
    await mongoose.disconnect()
    await replSet.stop()
  })
  await Promise.all([Event.init(), Festival.init(), Registration.init(), Notification.init(), ParticipantAllowance.init(), Team.init()])
  await Festival.create({ _id: 'festival', title: 'Festival', firstDate: '2026-01-01', clock: new Date('2026-01-01T00:00:00Z') })
  const ownerId = new mongoose.Types.ObjectId()
  const sharedId = new mongoose.Types.ObjectId()
  await ParticipantAllowance.create({ userId: sharedId, confirmedCount: 4 })
  const event = await Event.create({
    code: 'TEAMLIMIT', title: 'Team Limit', description: 'Test', format: 'Competition',
    capacity: 6, fee: 0, opening: new Date('2025-01-01T00:00:00Z'),
    closing: new Date('2027-01-01T00:00:00Z'), registeredCount: 0, published: true, ownerId,
  })
  const teams = []
  for (let i = 0; i < 6; i += 1) {
    teams.push(await Team.create({
      name: `Team ${i}`,
      eventId: event._id,
      captainId: sharedId,
      memberIds: [sharedId, new mongoose.Types.ObjectId(), new mongoose.Types.ObjectId()],
    }))
  }
  const results = await Promise.all(teams.map(async (team) => {
    const res = await response()
    await submitTeam({ params: { teamId: team._id }, user: { _id: sharedId } }, res)
    return res.statusCode
  }))
  const sharedAllowance = await ParticipantAllowance.findOne({ userId: sharedId })
  assert.ok(sharedAllowance.confirmedCount <= 5)
  assert.equal(await Registration.countDocuments({ eventId: event._id, roster: sharedId, status: 'Confirmed' }), sharedAllowance.confirmedCount - 4)
  assert.ok(results.some((status) => status === 201))
})

test('EntryMember prevents duplicate workshop and team active entries', { timeout: 180000 }, async (t) => {
  replSet = await MongoMemoryReplSet.create({
    instanceOpts: [{ launchTimeout: 120000 }],
    replSet: { count: 1, storageEngine: 'wiredTiger' },
  })
  await mongoose.connect(replSet.getUri())
  t.after(async () => {
    await mongoose.disconnect()
    await replSet.stop()
  })
  await Promise.all([Event.init(), Festival.init(), Registration.init(), Notification.init(), ParticipantAllowance.init(), EntryMember.init(), Team.init(), TeamMembership.init()])
  await Festival.create({ _id: 'festival', title: 'Festival', firstDate: '2026-01-01', clock: new Date('2026-01-01T00:00:00Z') })
  const ownerId = new mongoose.Types.ObjectId()
  const participantId = new mongoose.Types.ObjectId()
  const event = await Event.create({
    code: 'DUP', title: 'Duplicate', description: 'Test', format: 'Workshop',
    capacity: 10, fee: 0, opening: new Date('2025-01-01T00:00:00Z'),
    closing: new Date('2027-01-01T00:00:00Z'), registeredCount: 0, published: true, ownerId,
  })
  const results = await Promise.all(Array.from({ length: 8 }, async () => {
    const res = await response()
    await registerWorkshop({ params: { code: event.code }, user: { _id: participantId } }, res)
    return res.statusCode
  }))
  assert.equal(results.filter((status) => status === 201).length, 1)
  assert.equal(await Registration.countDocuments({ eventId: event._id, participantId, status: { $in: ['Confirmed', 'Waiting'] } }), 1)
  assert.equal(await EntryMember.countDocuments({ event: event._id, user: participantId, active: true }), 1)
})

test('TeamMembership prevents one participant in two competition teams', { timeout: 180000 }, async (t) => {
  replSet = await MongoMemoryReplSet.create({
    instanceOpts: [{ launchTimeout: 120000 }],
    replSet: { count: 1, storageEngine: 'wiredTiger' },
  })
  await mongoose.connect(replSet.getUri())
  t.after(async () => {
    await mongoose.disconnect()
    await replSet.stop()
  })
  await Promise.all([Event.init(), Festival.init(), Team.init(), TeamMembership.init()])
  await Festival.create({ _id: 'festival', title: 'Festival', firstDate: '2026-01-01', clock: new Date('2026-01-01T00:00:00Z') })
  const ownerId = new mongoose.Types.ObjectId()
  const participantId = new mongoose.Types.ObjectId()
  const event = await Event.create({
    code: 'ONE', title: 'One Team', description: 'Test', format: 'Competition',
    capacity: 5, fee: 0, opening: new Date('2025-01-01T00:00:00Z'),
    closing: new Date('2027-01-01T00:00:00Z'), published: true, ownerId,
  })
  const first = await response()
  await createTeam({ params: { code: event.code }, user: { _id: participantId }, body: { name: 'First' } }, first)
  const second = await response()
  await createTeam({ params: { code: event.code }, user: { _id: participantId }, body: { name: 'Second' } }, second)
  assert.equal(first.statusCode, 201)
  assert.equal(second.statusCode, 409)
  assert.equal(await TeamMembership.countDocuments({ competition: event._id, member: participantId, active: true }), 1)
})

test('strict waiting sequence orders same-minute requests by division and waitSeq', { timeout: 180000 }, async (t) => {
  replSet = await MongoMemoryReplSet.create({
    instanceOpts: [{ launchTimeout: 120000 }],
    replSet: { count: 1, storageEngine: 'wiredTiger' },
  })
  await mongoose.connect(replSet.getUri())
  t.after(async () => {
    await mongoose.disconnect()
    await replSet.stop()
  })
  await Promise.all([Event.init(), Festival.init(), Registration.init(), Notification.init(), ParticipantAllowance.init(), EntryMember.init(), WaitSequence.init()])
  await Festival.create({ _id: 'festival', title: 'Festival', firstDate: '2026-01-01', clock: new Date('2026-01-01T00:00:00Z') })
  const ownerId = new mongoose.Types.ObjectId()
  const event = await Event.create({
    code: 'SEQ', title: 'Sequence', description: 'Test', format: 'Workshop',
    capacity: 1, fee: 0, opening: new Date('2025-01-01T00:00:00Z'),
    closing: new Date('2027-01-01T00:00:00Z'), registeredCount: 1, published: true, ownerId,
  })
  await Registration.create({
    eventId: event._id, participantId: new mongoose.Types.ObjectId(), roster: [new mongoose.Types.ObjectId()],
    type: 'Individual', status: 'Confirmed', submittedAt: new Date(), paymentStatus: 'NotRequired',
  })
  const a = new mongoose.Types.ObjectId()
  const b = new mongoose.Types.ObjectId()
  const c = new mongoose.Types.ObjectId()
  for (const [id, division] of [[a, 'A'], [b, 'B'], [c, 'C']]) {
    const res = await response()
    await registerWorkshop({
      params: { code: event.code },
      user: { _id: id, academicDivision: division },
    }, res)
  }
  const waiting = await Registration.find({ eventId: event._id, status: 'Waiting' }).sort({ waitSeq: 1 })
  assert.deepEqual(waiting.map((entry) => entry.divisionAtSubmission), ['A', 'B', 'C'])
  const { rankClaims } = require('../services/registrationSettlement')
  const ranked = rankClaims(waiting.map((entry) => ({ entry }))).map(({ entry }) => entry.divisionAtSubmission)
  assert.deepEqual(ranked, ['C', 'B', 'A'])
})

test('cross-event settlement uses plain text code order and preserves promoted entry', { timeout: 180000 }, async (t) => {
  replSet = await MongoMemoryReplSet.create({
    instanceOpts: [{ launchTimeout: 120000 }],
    replSet: { count: 1, storageEngine: 'wiredTiger' },
  })
  await mongoose.connect(replSet.getUri())
  t.after(async () => {
    await mongoose.disconnect()
    await replSet.stop()
  })
  await Promise.all([Event.init(), Festival.init(), Registration.init(), Notification.init(), ParticipantAllowance.init()])
  const clock = new Date('2026-01-01T00:00:00Z')
  await Festival.create({ _id: 'festival', title: 'Festival', firstDate: '2026-01-01', clock })
  const ownerId = new mongoose.Types.ObjectId()
  const t9 = await Event.create({
    code: 'T9', title: 'T9', description: 'Test', format: 'Workshop',
    capacity: 2, fee: 0, opening: new Date('2025-01-01T00:00:00Z'),
    closing: new Date('2027-01-01T00:00:00Z'), registeredCount: 0, published: true, ownerId,
  })
  const t10 = await Event.create({
    code: 'T10', title: 'T10', description: 'Test', format: 'Workshop',
    capacity: 2, fee: 0, opening: new Date('2025-01-01T00:00:00Z'),
    closing: new Date('2027-01-01T00:00:00Z'), registeredCount: 0, published: true, ownerId,
  })
  const t9User = new mongoose.Types.ObjectId()
  const t10User = new mongoose.Types.ObjectId()
  await ParticipantAllowance.create([{ userId: t9User, confirmedCount: 0 }, { userId: t10User, confirmedCount: 0 }])
  const t9Entry = await Registration.create({
    eventId: t9._id, participantId: t9User, roster: [t9User], type: 'Individual',
    status: 'Waiting', submittedAt: new Date('2026-01-01T00:00:00Z'), waitSeq: 1,
    divisionAtSubmission: 'C', paymentStatus: 'NotRequired',
  })
  const t10Entry = await Registration.create({
    eventId: t10._id, participantId: t10User, roster: [t10User], type: 'Individual',
    status: 'Waiting', submittedAt: new Date('2026-01-01T00:00:00Z'), waitSeq: 2,
    divisionAtSubmission: 'C', paymentStatus: 'NotRequired',
  })
  await settleOpenEvents(clock)
  assert.equal((await Registration.findById(t10Entry._id)).status, 'Confirmed')
  assert.equal((await Registration.findById(t9Entry._id)).status, 'Confirmed')
  assert.equal(String((await Registration.findById(t10Entry._id))._id), String(t10Entry._id))
  assert.ok((await Registration.findById(t10Entry._id)).confirmedAt)
})

test('waiting withdrawal releases nothing and repeated withdrawal has no effect', { timeout: 180000 }, async (t) => {
  replSet = await MongoMemoryReplSet.create({
    instanceOpts: [{ launchTimeout: 120000 }],
    replSet: { count: 1, storageEngine: 'wiredTiger' },
  })
  await mongoose.connect(replSet.getUri())
  t.after(async () => {
    await mongoose.disconnect()
    await replSet.stop()
  })
  await Promise.all([Event.init(), Festival.init(), Registration.init(), Notification.init(), ParticipantAllowance.init(), EntryMember.init()])
  await Festival.create({ _id: 'festival', title: 'Festival', firstDate: '2026-01-01', clock: new Date('2026-01-01T00:00:00Z') })
  const ownerId = new mongoose.Types.ObjectId()
  const participantId = new mongoose.Types.ObjectId()
  await ParticipantAllowance.create({ userId: participantId, confirmedCount: 0 })
  const event = await Event.create({
    code: 'WAITWITH', title: 'Waiting Withdraw', description: 'Test', format: 'Workshop',
    capacity: 1, fee: 0, opening: new Date('2025-01-01T00:00:00Z'),
    closing: new Date('2027-01-01T00:00:00Z'), registeredCount: 0, published: true, ownerId,
  })
  const entry = await Registration.create({
    eventId: event._id, participantId, roster: [participantId], type: 'Individual',
    status: 'Waiting', submittedAt: new Date(), waitSeq: 1, divisionAtSubmission: 'C',
    paymentStatus: 'NotRequired',
  })
  const before = await Event.findById(event._id)
  const res = await response()
  await withdrawEntry({ params: { entryId: entry._id }, user: { _id: participantId, role: 'Participant' }, body: {} }, res)
  assert.equal(res.statusCode, 200)
  assert.equal((await Registration.findById(entry._id)).status, 'Withdrawn')
  assert.equal((await Event.findById(event._id)).registeredCount, before.registeredCount)
  assert.equal((await ParticipantAllowance.findOne({ userId: participantId })).confirmedCount, 0)
  const repeat = await response()
  await withdrawEntry({ params: { entryId: entry._id }, user: { _id: participantId, role: 'Participant' }, body: {} }, repeat)
  assert.equal(repeat.statusCode, 409)
})

test('confirmed withdrawal releases capacity and allowance then promotes waiting claim', { timeout: 180000 }, async (t) => {
  replSet = await MongoMemoryReplSet.create({
    instanceOpts: [{ launchTimeout: 120000 }],
    replSet: { count: 1, storageEngine: 'wiredTiger' },
  })
  await mongoose.connect(replSet.getUri())
  t.after(async () => {
    await mongoose.disconnect()
    await replSet.stop()
  })
  await Promise.all([Event.init(), Festival.init(), Registration.init(), Notification.init(), ParticipantAllowance.init(), EntryMember.init()])
  await Festival.create({ _id: 'festival', title: 'Festival', firstDate: '2026-01-01', clock: new Date('2026-01-01T00:00:00Z') })
  const ownerId = new mongoose.Types.ObjectId()
  const confirmedUser = new mongoose.Types.ObjectId()
  const waitingUser = new mongoose.Types.ObjectId()
  await ParticipantAllowance.create([
    { userId: confirmedUser, confirmedCount: 1 },
    { userId: waitingUser, confirmedCount: 0 },
  ])
  const event = await Event.create({
    code: 'WITHCONF', title: 'Confirmed Withdraw', description: 'Test', format: 'Workshop',
    capacity: 1, fee: 0, opening: new Date('2025-01-01T00:00:00Z'),
    closing: new Date('2027-01-01T00:00:00Z'), registeredCount: 1, published: true, ownerId,
  })
  const confirmedEntry = await Registration.create({
    eventId: event._id, participantId: confirmedUser, roster: [confirmedUser], type: 'Individual',
    status: 'Confirmed', submittedAt: new Date('2026-01-01T00:00:00Z'), waitSeq: 1,
    divisionAtSubmission: 'C', confirmedAt: new Date(), paymentStatus: 'NotRequired',
  })
  const waitingEntry = await Registration.create({
    eventId: event._id, participantId: waitingUser, roster: [waitingUser], type: 'Individual',
    status: 'Waiting', submittedAt: new Date('2026-01-01T00:00:01Z'), waitSeq: 2,
    divisionAtSubmission: 'C', paymentStatus: 'NotRequired',
  })
  await EntryMember.create([
    { entry: confirmedEntry._id, event: event._id, user: confirmedUser, active: true },
    { entry: waitingEntry._id, event: event._id, user: waitingUser, active: true },
  ], { ordered: true })
  const res = await response()
  await withdrawEntry({ params: { entryId: confirmedEntry._id }, user: { _id: confirmedUser, role: 'Participant' }, body: {} }, res)
  assert.equal(res.statusCode, 200)
  assert.equal((await ParticipantAllowance.findOne({ userId: confirmedUser })).confirmedCount, 0)
  assert.equal((await Registration.findById(waitingEntry._id)).status, 'Confirmed')
})

test('blocked claim becomes eligible after another confirmed withdrawal', { timeout: 180000 }, async (t) => {
  replSet = await MongoMemoryReplSet.create({
    instanceOpts: [{ launchTimeout: 120000 }],
    replSet: { count: 1, storageEngine: 'wiredTiger' },
  })
  await mongoose.connect(replSet.getUri())
  t.after(async () => {
    await mongoose.disconnect()
    await replSet.stop()
  })
  await Promise.all([Event.init(), Festival.init(), Registration.init(), Notification.init(), ParticipantAllowance.init(), EntryMember.init()])
  await Festival.create({ _id: 'festival', title: 'Festival', firstDate: '2026-01-01', clock: new Date('2026-01-01T00:00:00Z') })
  const ownerId = new mongoose.Types.ObjectId()
  const participantId = new mongoose.Types.ObjectId()
  await ParticipantAllowance.create({ userId: participantId, confirmedCount: 5 })
  const waitingEvent = await Event.create({
    code: 'BLOCK', title: 'Blocked', description: 'Test', format: 'Workshop',
    capacity: 1, fee: 0, opening: new Date('2025-01-01T00:00:00Z'),
    closing: new Date('2027-01-01T00:00:00Z'), registeredCount: 0, published: true, ownerId,
  })
  const withdrawEvent = await Event.create({
    code: 'WITHDRAW', title: 'Withdraw', description: 'Test', format: 'Workshop',
    capacity: 1, fee: 0, opening: new Date('2025-01-01T00:00:00Z'),
    closing: new Date('2027-01-01T00:00:00Z'), registeredCount: 1, published: true, ownerId,
  })
  const blocked = await Registration.create({
    eventId: waitingEvent._id, participantId, roster: [participantId], type: 'Individual',
    status: 'Waiting', submittedAt: new Date(), waitSeq: 1, divisionAtSubmission: 'C', paymentStatus: 'NotRequired',
  })
  const withdrawEntryRecord = await Registration.create({
    eventId: withdrawEvent._id, participantId, roster: [participantId], type: 'Individual',
    status: 'Confirmed', submittedAt: new Date(), confirmedAt: new Date(), paymentStatus: 'NotRequired',
  })
  for (let i = 0; i < 4; i += 1) {
    await Registration.create({
      eventId: withdrawEvent._id, participantId: new mongoose.Types.ObjectId(), roster: [new mongoose.Types.ObjectId()],
      type: 'Individual', status: 'Confirmed', submittedAt: new Date(), paymentStatus: 'NotRequired',
    })
  }
  const res = await response()
  await withdrawEntry({ params: { entryId: withdrawEntryRecord._id }, user: { _id: participantId, role: 'Participant' }, body: {} }, res)
  assert.equal(res.statusCode, 200)
  assert.equal((await Registration.findById(blocked._id)).status, 'Confirmed')
})

test('team lifecycle invitation authorization and duplicate rules', { timeout: 180000 }, async (t) => {
  replSet = await MongoMemoryReplSet.create({
    instanceOpts: [{ launchTimeout: 120000 }],
    replSet: { count: 1, storageEngine: 'wiredTiger' },
  })
  await mongoose.connect(replSet.getUri())
  t.after(async () => {
    await mongoose.disconnect()
    await replSet.stop()
  })
  await Promise.all([Event.init(), Festival.init(), Team.init(), TeamMembership.init(), Invitation.init(), Notification.init(), User.init()])
  await Festival.create({ _id: 'festival', title: 'Festival', firstDate: '2026-01-01', clock: new Date('2026-01-01T00:00:00Z') })
  const ownerId = new mongoose.Types.ObjectId()
  const captainId = new mongoose.Types.ObjectId()
  const recipientId = new mongoose.Types.ObjectId()
  const strangerId = new mongoose.Types.ObjectId()
  await User.create([
    { _id: captainId, name: 'Captain', email: 'captain@example.com', passwordHash: 'x', role: 'Participant', academicDivision: 'C' },
    { _id: recipientId, name: 'Recipient', email: 'recipient@example.com', passwordHash: 'x', role: 'Participant', academicDivision: 'B' },
  ])
  const event = await Event.create({
    code: 'TEAM6', title: 'Team Lifecycle', description: 'Test', format: 'Competition',
    capacity: 5, fee: 0, opening: new Date('2025-01-01T00:00:00Z'),
    closing: new Date('2027-01-01T00:00:00Z'), published: true, ownerId,
  })
  const teamCreateRes = await response()
  await createTeam({ params: { code: event.code }, user: { _id: captainId }, body: { name: 'Lifecycle Team' } }, teamCreateRes)
  assert.equal(teamCreateRes.statusCode, 201)
  const teamId = teamCreateRes.body.team._id
  const inviteOne = await response()
  await inviteMember({ params: { teamId }, user: { _id: captainId }, body: { email: 'recipient@example.com' } }, inviteOne)
  assert.equal(inviteOne.statusCode, 201)
  const inviteDuplicate = await response()
  await inviteMember({ params: { teamId }, user: { _id: captainId }, body: { email: 'recipient@example.com' } }, inviteDuplicate)
  assert.equal(inviteDuplicate.statusCode, 409)
  const inviteUnauthorized = await response()
  await inviteMember({ params: { teamId }, user: { _id: strangerId }, body: { email: 'recipient@example.com' } }, inviteUnauthorized)
  assert.equal(inviteUnauthorized.statusCode, 403)

  const pending = await Invitation.findOne({ teamId, recipientId })
  const nonRecipient = await response()
  await respondInvitation({ params: { invitationId: pending._id }, user: { _id: strangerId }, body: { accept: true } }, nonRecipient)
  assert.equal(nonRecipient.statusCode, 403)
  assert.equal((await Invitation.findById(pending._id)).status, 'Pending')
})

test('captain cannot leave without transfer and leave is blocked when locked', { timeout: 180000 }, async (t) => {
  replSet = await MongoMemoryReplSet.create({
    instanceOpts: [{ launchTimeout: 120000 }],
    replSet: { count: 1, storageEngine: 'wiredTiger' },
  })
  await mongoose.connect(replSet.getUri())
  t.after(async () => {
    await mongoose.disconnect()
    await replSet.stop()
  })
  await Promise.all([Event.init(), Festival.init(), Team.init()])
  await Festival.create({ _id: 'festival', title: 'Festival', firstDate: '2026-01-01', clock: new Date('2026-01-01T00:00:00Z') })
  const ownerId = new mongoose.Types.ObjectId()
  const captainId = new mongoose.Types.ObjectId()
  const memberId = new mongoose.Types.ObjectId()
  const event = await Event.create({
    code: 'LOCK', title: 'Lock', description: 'Test', format: 'Competition',
    capacity: 5, fee: 0, opening: new Date('2025-01-01T00:00:00Z'),
    closing: new Date('2027-01-01T00:00:00Z'), published: true, ownerId,
  })
  const team = await Team.create({ name: 'Locked Team', eventId: event._id, captainId, memberIds: [captainId, memberId], status: 'Open' })
  const captainLeave = await response()
  await leaveTeam({ params: { teamId: team._id }, user: { _id: captainId } }, captainLeave)
  assert.equal(captainLeave.statusCode, 400)
  assert.deepEqual((await Team.findById(team._id)).memberIds.map(String), [String(captainId), String(memberId)])

  await Team.updateOne({ _id: team._id }, { $set: { status: 'Locked' } })
  const memberLeave = await response()
  await leaveTeam({ params: { teamId: team._id }, user: { _id: memberId } }, memberLeave)
  assert.equal(memberLeave.statusCode, 400)
})

test('forming a team expires participant pending invitations for the competition', { timeout: 180000 }, async (t) => {
  replSet = await MongoMemoryReplSet.create({
    instanceOpts: [{ launchTimeout: 120000 }],
    replSet: { count: 1, storageEngine: 'wiredTiger' },
  })
  await mongoose.connect(replSet.getUri())
  t.after(async () => {
    await mongoose.disconnect()
    await replSet.stop()
  })
  await Promise.all([Event.init(), Festival.init(), Team.init(), TeamMembership.init(), Invitation.init(), Notification.init(), User.init()])
  await Festival.create({ _id: 'festival', title: 'Festival', firstDate: '2026-01-01', clock: new Date('2026-01-01T00:00:00Z') })
  const ownerId = new mongoose.Types.ObjectId()
  const otherCaptainId = new mongoose.Types.ObjectId()
  const targetId = new mongoose.Types.ObjectId()
  await User.create([
    { _id: otherCaptainId, name: 'Other Captain', email: 'other-captain@example.com', passwordHash: 'x', role: 'Participant', academicDivision: 'C' },
    { _id: targetId, name: 'Target', email: 'target@example.com', passwordHash: 'x', role: 'Participant', academicDivision: 'B' },
  ])
  const event = await Event.create({
    code: 'FORM', title: 'Formation', description: 'Test', format: 'Competition',
    capacity: 5, fee: 0, opening: new Date('2025-01-01T00:00:00Z'),
    closing: new Date('2027-01-01T00:00:00Z'), published: true, ownerId,
  })
  const otherTeam = await Team.create({ name: 'Other Team', eventId: event._id, captainId: otherCaptainId, memberIds: [otherCaptainId] })
  await TeamMembership.create({ team: otherTeam._id, competition: event._id, member: otherCaptainId, active: true })
  const pending = await Invitation.create({ eventId: event._id, teamId: otherTeam._id, senderId: otherCaptainId, recipientId: targetId, status: 'Pending' })
  const form = await response()
  await createTeam({ params: { code: event.code }, user: { _id: targetId }, body: { name: 'Target Team' } }, form)
  assert.equal(form.statusCode, 201)
  const expired = await Invitation.findById(pending._id)
  assert.equal(expired.status, 'Expired')
  assert.equal(expired.outcome, 'Expired')
  assert.ok(expired.respondedAt)
})

test('history snapshot remains unchanged after roster change and promotion preserves entry', { timeout: 180000 }, async (t) => {
  replSet = await MongoMemoryReplSet.create({
    instanceOpts: [{ launchTimeout: 120000 }],
    replSet: { count: 1, storageEngine: 'wiredTiger' },
  })
  await mongoose.connect(replSet.getUri())
  t.after(async () => {
    await mongoose.disconnect()
    await replSet.stop()
  })
  await Promise.all([Event.init(), Festival.init(), Registration.init(), ParticipantAllowance.init(), EntryMember.init(), Team.init(), TeamMembership.init(), User.init()])
  await Festival.create({ _id: 'festival', title: 'Festival', firstDate: '2026-01-01', clock: new Date('2026-01-01T00:00:00Z') })
  const ownerId = new mongoose.Types.ObjectId()
  const captainId = new mongoose.Types.ObjectId()
  const memberId = new mongoose.Types.ObjectId()
  await User.create([
    { _id: captainId, name: 'Captain Snapshot', email: 'snapshot-captain@example.com', passwordHash: 'x', role: 'Participant', academicDivision: 'C' },
    { _id: memberId, name: 'Member Snapshot', email: 'snapshot-member@example.com', passwordHash: 'x', role: 'Participant', academicDivision: 'B' },
  ])
  const event = await Event.create({
    code: 'HIST', title: 'History', description: 'Test', format: 'Competition',
    capacity: 1, fee: 0, opening: new Date('2025-01-01T00:00:00Z'),
    closing: new Date('2027-01-01T00:00:00Z'), registeredCount: 0, published: true, ownerId,
  })
  const team = await Team.create({ name: 'Snapshot Team', eventId: event._id, captainId, memberIds: [captainId, memberId] })
  const submittedAt = new Date('2026-01-01T00:00:00Z')
  const entry = await Registration.create({
    eventId: event._id, teamId: team._id, roster: [captainId, memberId],
    originalCaptainId: captainId, type: 'Team', status: 'Waiting', submittedAt, waitSeq: 1,
    divisionAtSubmission: 'C', captainAtSubmission: captainId,
    rosterAtSubmission: [{ userId: captainId, name: 'Captain Snapshot' }, { userId: memberId, name: 'Member Snapshot' }],
    captainAtSubmissionSnapshot: { userId: captainId, name: 'Captain Snapshot' },
    confirmedAt: null, paymentStatus: 'NotRequired',
  })
  await Team.updateOne({ _id: team._id }, { $set: { memberIds: [memberId] } })
  await settleOpenEvents(new Date('2026-01-01T00:00:00Z'))
  const promoted = await Registration.findById(entry._id)
  assert.equal(String(promoted._id), String(entry._id))
  assert.equal(promoted.submittedAt.getTime(), submittedAt.getTime())
  assert.ok(promoted.confirmedAt)
  assert.deepEqual(promoted.rosterAtSubmission.map((member) => member.name), ['Captain Snapshot', 'Member Snapshot'])
  assert.equal(promoted.captainAtSubmissionSnapshot.name, 'Captain Snapshot')
})

test('every team member sees the same entry in participant history', { timeout: 180000 }, async (t) => {
  replSet = await MongoMemoryReplSet.create({
    instanceOpts: [{ launchTimeout: 120000 }],
    replSet: { count: 1, storageEngine: 'wiredTiger' },
  })
  await mongoose.connect(replSet.getUri())
  t.after(async () => {
    await mongoose.disconnect()
    await replSet.stop()
  })
  await Promise.all([Event.init(), Registration.init(), User.init()])
  const ownerId = new mongoose.Types.ObjectId()
  const users = [
    await User.create({ name: 'One', email: 'history-one@example.com', passwordHash: 'x', role: 'Participant', academicDivision: 'C' }),
    await User.create({ name: 'Two', email: 'history-two@example.com', passwordHash: 'x', role: 'Participant', academicDivision: 'C' }),
  ]
  const event = await Event.create({
    code: 'TEAMHIST', title: 'Team History', description: 'Test', format: 'Competition',
    capacity: 5, fee: 0, opening: new Date('2025-01-01T00:00:00Z'),
    closing: new Date('2027-01-01T00:00:00Z'), published: true, ownerId,
  })
  const entry = await Registration.create({
    eventId: event._id, roster: users.map((user) => user._id), type: 'Team', status: 'Waiting',
    submittedAt: new Date(), waitSeq: 1, divisionAtSubmission: 'C', captainAtSubmission: users[0]._id,
    rosterAtSubmission: users.map((user) => ({ userId: user._id, name: user.name })),
    captainAtSubmissionSnapshot: { userId: users[0]._id, name: users[0].name },
    paymentStatus: 'NotRequired',
  })
  for (const user of users) {
    const res = await response()
    await participantEntries({ user }, res)
    assert.equal(res.statusCode, 200)
    assert.equal(res.body.history[0].entryId.toString(), entry._id.toString())
  }
})

test('duplicate and rejected actions create no extra notices', { timeout: 180000 }, async (t) => {
  replSet = await MongoMemoryReplSet.create({
    instanceOpts: [{ launchTimeout: 120000 }],
    replSet: { count: 1, storageEngine: 'wiredTiger' },
  })
  await mongoose.connect(replSet.getUri())
  t.after(async () => {
    await mongoose.disconnect()
    await replSet.stop()
  })
  await Promise.all([Event.init(), Festival.init(), Registration.init(), Notification.init(), ParticipantAllowance.init(), EntryMember.init()])
  await Festival.create({ _id: 'festival', title: 'Festival', firstDate: '2026-01-01', clock: new Date('2026-01-01T00:00:00Z') })
  const ownerId = new mongoose.Types.ObjectId()
  const participantId = new mongoose.Types.ObjectId()
  const event = await Event.create({
    code: 'NOTICE', title: 'Notice', description: 'Test', format: 'Workshop',
    capacity: 2, fee: 0, opening: new Date('2025-01-01T00:00:00Z'),
    closing: new Date('2027-01-01T00:00:00Z'), registeredCount: 0, published: true, ownerId,
  })
  const first = await response()
  await registerWorkshop({ params: { code: event.code }, user: { _id: participantId } }, first)
  const countAfterFirst = await Notification.countDocuments({ recipientId: participantId })
  assert.equal(countAfterFirst, 1)
  const duplicate = await response()
  await registerWorkshop({ params: { code: event.code }, user: { _id: participantId } }, duplicate)
  assert.equal(duplicate.statusCode, 409)
  assert.equal(await Notification.countDocuments({ recipientId: participantId }), countAfterFirst)

  const entry = await Registration.findOne({ eventId: event._id, participantId })
  const repeat = await response()
  await withdrawEntry({ params: { entryId: entry._id }, user: { _id: participantId }, body: {} }, repeat)
  const countAfterWithdraw = await Notification.countDocuments({ recipientId: participantId })
  assert.equal(repeat.statusCode, 200)
  const repeatWithdraw = await response()
  await withdrawEntry({ params: { entryId: entry._id }, user: { _id: participantId }, body: {} }, repeatWithdraw)
  assert.equal(repeatWithdraw.statusCode, 409)
  assert.equal(await Notification.countDocuments({ recipientId: participantId }), countAfterWithdraw)
})

test('mark-read and unread count persist across sign-out/sign-in', { timeout: 180000 }, async (t) => {
  replSet = await MongoMemoryReplSet.create({
    instanceOpts: [{ launchTimeout: 120000 }],
    replSet: { count: 1, storageEngine: 'wiredTiger' },
  })
  await mongoose.connect(replSet.getUri())
  t.after(async () => {
    await mongoose.disconnect()
    await replSet.stop()
  })
  await Promise.all([Notification.init(), RevokedToken.init(), User.init()])
  const bcrypt = require('bcryptjs')
  const user = await User.create({
    name: 'Notice User',
    email: 'notice-session@example.com',
    passwordHash: await bcrypt.hash('password', 4),
    role: 'Participant',
    academicDivision: 'C',
  })
  const notice = await Notification.create({
    recipientId: user._id,
    action: 'Confirmed',
    message: 'TEST: entry confirmed',
  })
  const notificationRes = await response()
  await notifications({ user }, notificationRes)
  assert.equal(notificationRes.body.unreadCount, 1)

  const markRes = await response()
  await markNotificationRead({ user, params: { notificationId: notice._id } }, markRes)
  const afterRead = await response()
  await notifications({ user }, afterRead)
  assert.equal(afterRead.body.unreadCount, 0)
  assert.equal((await Notification.findById(notice._id)).read, true)

  const signInRes = await response()
  await authSignIn({
    body: { email: user.email, password: 'password' },
    loginRateLimitKey: 'notice-session',
  }, signInRes)
  assert.ok(signInRes.body.token)
  const logoutRes = await response()
  await authLogout({
    authPayload: { exp: Math.floor(Date.now() / 1000) + 3600 },
    authToken: signInRes.body.token,
  }, logoutRes)
  assert.equal(logoutRes.body.message, 'Signed out.')
  const secondSignInRes = await response()
  await authSignIn({
    body: { email: user.email, password: 'password' },
    loginRateLimitKey: 'notice-session-2',
  }, secondSignInRes)
  assert.ok(secondSignInRes.body.token)
  const afterSignIn = await response()
  await notifications({ user }, afterSignIn)
  assert.equal(afterSignIn.body.unreadCount, 0)
})

test('clock advance processes three closings and re-run is idempotent', { timeout: 180000 }, async (t) => {
  replSet = await MongoMemoryReplSet.create({
    instanceOpts: [{ launchTimeout: 120000 }],
    replSet: { count: 1, storageEngine: 'wiredTiger' },
  })
  await mongoose.connect(replSet.getUri())
  t.after(async () => {
    await mongoose.disconnect()
    await replSet.stop()
  })
  await Promise.all([Event.init(), Festival.init(), Registration.init(), Invitation.init(), Team.init(), Notification.init()])
  await Festival.create({ _id: 'festival', title: 'Festival', firstDate: '2026-01-02', clock: new Date('2025-12-31T18:00:00Z') })
  const ownerId = new mongoose.Types.ObjectId()
  const entrantId = new mongoose.Types.ObjectId()
  for (let i = 1; i <= 3; i += 1) {
    const closing = new Date(`2025-12-31T${19 + i}:00:00Z`)
    const event = await Event.create({
      code: `CLOCK${i}`, title: `Clock ${i}`, description: 'Test', format: 'Workshop',
      capacity: 2, fee: 0, opening: new Date('2025-12-31T18:00:00Z'),
      closing, published: true, ownerId,
    })
    await Registration.create({
      eventId: event._id, participantId: entrantId, roster: [entrantId], type: 'Individual',
      status: 'Waiting', submittedAt: new Date(), waitSeq: i, divisionAtSubmission: 'C', paymentStatus: 'NotRequired',
    })
  }
  const res = await response()
  await advanceClock({ body: { clock: '2026-01-01T04:00' }, user: { role: 'Admin' } }, res)
  assert.equal(res.statusCode, 200, res.body?.message)
  assert.equal(await Registration.countDocuments({ status: 'Expired' }), 3)
  const festival = await Festival.findById('festival')
  const processedCount = festival.processedClosingEventIds.length
  const rerun = await response()
  await advanceClock({ body: { clock: '2026-01-01T04:00' }, user: { role: 'Admin' } }, rerun)
  assert.equal(rerun.statusCode, 400)
  assert.equal((await Festival.findById('festival')).processedClosingEventIds.length, processedCount)
})

test('non-admin clock advance is forbidden', () => {
  let statusCode = 200
  const res = {
    status(code) { statusCode = code; return this },
    json() { return this },
  }
  authorize('Admin')({ user: { role: 'Organizer' } }, res, () => { statusCode = 204 })
  assert.equal(statusCode, 403)
})

test('registration and withdrawal actions are rejected after closing', { timeout: 180000 }, async (t) => {
  replSet = await MongoMemoryReplSet.create({
    instanceOpts: [{ launchTimeout: 120000 }],
    replSet: { count: 1, storageEngine: 'wiredTiger' },
  })
  await mongoose.connect(replSet.getUri())
  t.after(async () => {
    await mongoose.disconnect()
    await replSet.stop()
  })
  await Promise.all([Event.init(), Festival.init(), Registration.init(), Notification.init(), ParticipantAllowance.init(), EntryMember.init()])
  await Festival.create({ _id: 'festival', title: 'Festival', firstDate: '2026-01-02', clock: new Date('2026-01-01T19:00:00Z') })
  const ownerId = new mongoose.Types.ObjectId()
  const participantId = new mongoose.Types.ObjectId()
  const event = await Event.create({
    code: 'AFTER', title: 'After', description: 'Test', format: 'Workshop',
    capacity: 2, fee: 0, opening: new Date('2025-12-31T18:00:00Z'),
    closing: new Date('2025-12-31T20:00:00Z'), published: true, ownerId,
  })
  const entry = await Registration.create({
    eventId: event._id, participantId, roster: [participantId], type: 'Individual',
    status: 'Waiting', submittedAt: new Date(), paymentStatus: 'NotRequired',
  })
  const beforeRegistrations = await Registration.countDocuments({})
  const registerRes = await response()
  await registerWorkshop({ params: { code: event.code }, user: { _id: new mongoose.Types.ObjectId() } }, registerRes)
  assert.equal(registerRes.statusCode, 400)
  const withdrawRes = await response()
  await withdrawEntry({ params: { entryId: entry._id }, user: { _id: participantId }, body: {} }, withdrawRes)
  assert.equal(withdrawRes.statusCode, 400)
  assert.equal(await Registration.countDocuments({}), beforeRegistrations)
})

test('participant event view reports vacancies queue status and allowance', { timeout: 180000 }, async (t) => {
  replSet = await MongoMemoryReplSet.create({
    instanceOpts: [{ launchTimeout: 120000 }],
    replSet: { count: 1, storageEngine: 'wiredTiger' },
  })
  await mongoose.connect(replSet.getUri())
  t.after(async () => {
    await mongoose.disconnect()
    await replSet.stop()
  })
  await Promise.all([Event.init(), Festival.init(), Registration.init(), ParticipantAllowance.init(), User.init()])
  await Festival.create({ _id: 'festival', title: 'Festival', firstDate: '2026-01-02', clock: new Date('2026-01-01T18:00:00Z') })
  const ownerId = new mongoose.Types.ObjectId()
  const participant = await User.create({ name: 'View User', email: 'view-user@example.com', passwordHash: 'x', role: 'Participant', academicDivision: 'C' })
  await ParticipantAllowance.create({ userId: participant._id, confirmedCount: 2 })
  const event = await Event.create({
    code: 'VIEW', title: 'View', description: 'Test', format: 'Workshop',
    capacity: 3, fee: 0, opening: new Date('2025-12-31T18:00:00Z'),
    closing: new Date('2027-01-01T00:00:00Z'), registeredCount: 2, published: true, ownerId,
  })
  await Registration.create([
    { eventId: event._id, participantId: participant._id, roster: [participant._id], type: 'Individual', status: 'Waiting', submittedAt: new Date(), paymentStatus: 'NotRequired' },
  ])
  await Registration.create([
    { eventId: event._id, participantId: new mongoose.Types.ObjectId(), roster: [new mongoose.Types.ObjectId()], type: 'Individual', status: 'Confirmed', submittedAt: new Date(), paymentStatus: 'NotRequired' },
  ])
  const res = await response()
  await getEvent({ params: { code: event.code }, user: { _id: participant._id, role: 'Participant', id: participant._id.toString() } }, res)
  assert.equal(res.statusCode, 200)
  assert.equal(res.body.vacancies, 2)
  assert.equal(res.body.queueSize, 1)
  assert.equal(res.body.myStatus, 'Waiting')
  assert.equal(res.body.remainingAllowance, 3)
})

test('organizer cannot view or withdraw another organizer event', { timeout: 180000 }, async (t) => {
  replSet = await MongoMemoryReplSet.create({
    instanceOpts: [{ launchTimeout: 120000 }],
    replSet: { count: 1, storageEngine: 'wiredTiger' },
  })
  await mongoose.connect(replSet.getUri())
  t.after(async () => {
    await mongoose.disconnect()
    await replSet.stop()
  })
  await Promise.all([Event.init(), Festival.init(), Registration.init(), Notification.init()])
  await Festival.create({ _id: 'festival', title: 'Festival', firstDate: '2026-01-02', clock: new Date('2026-01-01T18:00:00Z') })
  const ownerA = new mongoose.Types.ObjectId()
  const ownerB = new mongoose.Types.ObjectId()
  const entrant = new mongoose.Types.ObjectId()
  const event = await Event.create({
    code: 'PRIVATE', title: 'Private', description: 'Test', format: 'Workshop',
    capacity: 2, fee: 0, opening: new Date('2025-12-31T18:00:00Z'),
    closing: new Date('2027-01-01T00:00:00Z'), published: true, ownerId: ownerA,
  })
  const entry = await Registration.create({
    eventId: event._id, participantId: entrant, roster: [entrant], type: 'Individual',
    status: 'Confirmed', submittedAt: new Date(), confirmedAt: new Date(), paymentStatus: 'NotRequired',
  })
  const view = await response()
  await ownerEventRegistrations({ params: { code: event.code }, user: { _id: ownerB, role: 'Organizer' } }, view)
  assert.equal(view.statusCode, 403)
  const withdraw = await response()
  await withdrawEntry({ params: { entryId: entry._id }, user: { _id: ownerB, role: 'Organizer' }, body: { reason: 'unauthorized' } }, withdraw)
  assert.equal(withdraw.statusCode, 403)
  assert.equal((await Registration.findById(entry._id)).status, 'Confirmed')
})

test('organizer view ranks claims and lists blocking members', { timeout: 180000 }, async (t) => {
  replSet = await MongoMemoryReplSet.create({
    instanceOpts: [{ launchTimeout: 120000 }],
    replSet: { count: 1, storageEngine: 'wiredTiger' },
  })
  await mongoose.connect(replSet.getUri())
  t.after(async () => {
    await mongoose.disconnect()
    await replSet.stop()
  })
  await Promise.all([Event.init(), Festival.init(), Registration.init(), ParticipantAllowance.init(), User.init()])
  await Festival.create({ _id: 'festival', title: 'Festival', firstDate: '2026-01-02', clock: new Date('2026-01-01T18:00:00Z') })
  const ownerId = new mongoose.Types.ObjectId()
  const cUser = await User.create({ name: 'C', email: 'org-c@example.com', passwordHash: 'x', role: 'Participant', academicDivision: 'C' })
  const bUser = await User.create({ name: 'B', email: 'org-b@example.com', passwordHash: 'x', role: 'Participant', academicDivision: 'B' })
  await ParticipantAllowance.create({ userId: bUser._id, confirmedCount: 5 })
  const event = await Event.create({
    code: 'QUEUE', title: 'Queue', description: 'Test', format: 'Workshop',
    capacity: 3, fee: 0, opening: new Date('2025-12-31T18:00:00Z'),
    closing: new Date('2027-01-01T00:00:00Z'), published: true, ownerId,
  })
  await Registration.create([
    { eventId: event._id, participantId: bUser._id, roster: [bUser._id], type: 'Individual', status: 'Waiting', waitSeq: 1, divisionAtSubmission: 'B', submittedAt: new Date(), paymentStatus: 'NotRequired' },
    { eventId: event._id, participantId: cUser._id, roster: [cUser._id], type: 'Individual', status: 'Waiting', waitSeq: 2, divisionAtSubmission: 'C', submittedAt: new Date(), paymentStatus: 'NotRequired' },
  ])
  const res = await response()
  await ownerEventRegistrations({ params: { code: event.code }, user: { _id: ownerId, role: 'Organizer' } }, res)
  assert.equal(res.statusCode, 200)
  assert.equal((res.body.waiting[0].participantId._id || res.body.waiting[0].participantId).toString(), cUser._id.toString())
  const blocking = res.body.orderedClaims[1].blockingMembers[0]
  assert.equal((blocking._id || blocking).toString(), bUser._id.toString())
})

test('owner withdrawal without reason changes nothing', { timeout: 180000 }, async (t) => {
  replSet = await MongoMemoryReplSet.create({
    instanceOpts: [{ launchTimeout: 120000 }],
    replSet: { count: 1, storageEngine: 'wiredTiger' },
  })
  await mongoose.connect(replSet.getUri())
  t.after(async () => {
    await mongoose.disconnect()
    await replSet.stop()
  })
  await Promise.all([Event.init(), Festival.init(), Registration.init(), Notification.init()])
  await Festival.create({ _id: 'festival', title: 'Festival', firstDate: '2026-01-02', clock: new Date('2026-01-01T18:00:00Z') })
  const ownerId = new mongoose.Types.ObjectId()
  const entrantId = new mongoose.Types.ObjectId()
  const event = await Event.create({
    code: 'REASON', title: 'Reason', description: 'Test', format: 'Workshop',
    capacity: 2, fee: 0, opening: new Date('2025-12-31T18:00:00Z'),
    closing: new Date('2027-01-01T00:00:00Z'), published: true, ownerId,
  })
  const entry = await Registration.create({
    eventId: event._id, participantId: entrantId, roster: [entrantId], type: 'Individual',
    status: 'Confirmed', submittedAt: new Date(), confirmedAt: new Date(), paymentStatus: 'NotRequired',
  })
  const beforeNotices = await Notification.countDocuments({})
  const res = await response()
  await withdrawEntry({ params: { entryId: entry._id }, user: { _id: ownerId, role: 'Organizer' }, body: {} }, res)
  assert.equal(res.statusCode, 400)
  assert.equal((await Registration.findById(entry._id)).status, 'Confirmed')
  assert.equal(await Notification.countDocuments({}), beforeNotices)
})
