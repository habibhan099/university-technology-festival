const test = require('node:test')
const assert = require('node:assert/strict')
const mongoose = require('mongoose')
process.env.MONGOMS_VERSION = '8.0.12'
const { MongoMemoryReplSet } = require('mongodb-memory-server')
const seed = require('../scripts/seedP36')
const User = require('../models/User')
const Event = require('../models/Event')

test('P36 seed is repeatable and assigns roles/events correctly', { timeout: 180000 }, async (t) => {
  const replSet = await MongoMemoryReplSet.create({
    instanceOpts: [{ launchTimeout: 120000 }],
    replSet: { count: 1, storageEngine: 'wiredTiger' },
  })
  t.after(async () => {
    await mongoose.disconnect()
    await replSet.stop()
  })
  process.env.SEED_ADMIN_EMAIL = 'seed-admin@example.test'
  process.env.SEED_ADMIN_PASSWORD = 'admin-password'
  process.env.SEED_ORGANIZER_A_EMAIL = 'seed-org-a@example.test'
  process.env.SEED_ORGANIZER_A_PASSWORD = 'org-a-password'
  process.env.SEED_ORGANIZER_B_EMAIL = 'seed-org-b@example.test'
  process.env.SEED_ORGANIZER_B_PASSWORD = 'org-b-password'
  process.env.SEED_PARTICIPANT_EMAIL = 'seed-participant@example.test'
  process.env.SEED_PARTICIPANT_PASSWORD = 'participant-password'
  for (let i = 1; i <= 3; i += 1) {
    process.env[`SEED_JUDGE_${i}_EMAIL`] = `seed-judge-${i}@example.test`
    process.env[`SEED_JUDGE_${i}_PASSWORD`] = `judge-${i}-password`
  }

  await seed(replSet.getUri())
  await seed(replSet.getUri())
  await mongoose.connect(replSet.getUri())
  assert.equal(await User.countDocuments({ role: 'Admin' }), 1)
  assert.equal(await User.countDocuments({ role: 'Organizer' }), 2)
  assert.ok(await User.countDocuments({ role: 'Participant' }) >= 4)
  const organizers = await User.find({ role: 'Organizer' }).sort({ email: 1 })
  const workshop = await Event.findOne({ code: 'SEEDW1' })
  const competition = await Event.findOne({ code: 'SEEDC1' })
  assert.notEqual(workshop.ownerId.toString(), competition.ownerId.toString())
  assert.ok(organizers.some((user) => user._id.toString() === workshop.ownerId.toString()))
  assert.ok(organizers.some((user) => user._id.toString() === competition.ownerId.toString()))
  assert.equal(workshop.format, 'Workshop')
  assert.equal(competition.format, 'Competition')
})
