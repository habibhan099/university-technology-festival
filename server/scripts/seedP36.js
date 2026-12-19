const bcrypt = require('bcryptjs')
const mongoose = require('mongoose')
const User = require('../models/User')
const Event = require('../models/Event')
const Festival = require('../models/Festival')

const required = (name) => {
  const value = process.env[name]
  if (!value) throw new Error(`${name} is required`)
  return value
}

async function seed(uri = process.env.MONGODB_URI) {
  if (!uri) throw new Error('MONGODB_URI is required')
  await mongoose.connect(uri)
  const adminEmail = required('SEED_ADMIN_EMAIL')
  const adminPassword = required('SEED_ADMIN_PASSWORD')
  const organizerAEmail = required('SEED_ORGANIZER_A_EMAIL')
  const organizerAPassword = required('SEED_ORGANIZER_A_PASSWORD')
  const organizerBEmail = required('SEED_ORGANIZER_B_EMAIL')
  const organizerBPassword = required('SEED_ORGANIZER_B_PASSWORD')
  const participantEmail = required('SEED_PARTICIPANT_EMAIL')
  const participantPassword = required('SEED_PARTICIPANT_PASSWORD')
  const judgeCredentials = [1, 2, 3].map((n) => ({ email: process.env[`SEED_JUDGE_${n}_EMAIL`], password: process.env[`SEED_JUDGE_${n}_PASSWORD`], name: `Judge ${n}` }))
  if (judgeCredentials.some((judge) => Boolean(judge.email) !== Boolean(judge.password))) throw new Error('Provide both email and password for each configured seed judge.')
  if (judgeCredentials.some((judge) => !judge.email || !judge.password)) throw new Error('All three judge email/password pairs are required to seed a competition that can be scheduled and evaluated.')

  const accounts = [
    [adminEmail, adminPassword, 'Administrator', 'Admin'],
    [organizerAEmail, organizerAPassword, 'Organizer A', 'Organizer'],
    [organizerBEmail, organizerBPassword, 'Organizer B', 'Organizer'],
    [participantEmail, participantPassword, 'Participant', 'Participant'],
    ...judgeCredentials.filter((judge) => judge.email && judge.password).map((judge) => [judge.email, judge.password, judge.name, 'Judge']),
  ]
  const users = {}
  for (const [email, password, name, role] of accounts) {
    const normalized = email.trim().toLowerCase()
    let user = await User.findOne({ email: normalized })
    if (user && user.role !== role) throw new Error(`${normalized} already exists with role ${user.role}; expected ${role}.`)
    if (!user) {
      user = await User.create({
        name,
        email: normalized,
        passwordHash: await bcrypt.hash(password, 10),
        role,
        university: 'Demo University',
        academicDivision: role === 'Participant' ? 'C' : undefined,
      })
    }
    users[role + (role === 'Organizer' ? name.slice(-1) : '')] = user
  }

  const organizers = await User.find({ role: 'Organizer' }).sort({ email: 1 }).limit(2)
  for (let i = 1; i <= 3; i += 1) {
    await User.findOneAndUpdate(
      { email: `demo-participant-${i}@example.test` },
      {
        $setOnInsert: {
          name: `Demo Participant ${i}`,
          email: `demo-participant-${i}@example.test`,
          passwordHash: await bcrypt.hash(`demo-participant-${i}-password`, 10),
          role: 'Participant',
          university: 'Demo University',
          academicDivision: ['A', 'B', 'C'][i - 1],
        },
      },
      { upsert: true },
    )
  }

  let festival = await Festival.findById('festival')
  const isSeedFestival =
    festival?.datesLocked &&
    festival.firstDate === '2026-01-03' &&
    new Date(festival.clock).toISOString() === '2026-01-01T18:00:00.000Z'
  if (festival?.datesLocked && !isSeedFestival) {
    throw new Error('seed:p36 requires an unlocked festival configuration. Use a fresh assessment database or clear the previous seed fixture first.')
  }
  if (!festival) festival = new Festival({ _id: 'festival' })
  festival.title = 'University Technology Festival'
  festival.firstDate = '2026-01-03'
  festival.clock = new Date('2026-01-01T18:00:00.000Z')
  festival.datesLocked = true
  await festival.save()
  const now = new Date(festival.clock)
  const judges = await User.find({ role: 'Judge', email: { $in: judgeCredentials.map((judge) => judge.email.trim().toLowerCase()) } }).sort({ email: 1 })
  if (judges.length !== 3) throw new Error('Exactly three configured seed judges must exist before creating the seed competition.')
  await Festival.updateOne({ _id: 'festival' }, { $set: { datesLocked: true } })
  const workshopOwner = users.OrganizerA
  const competitionOwner = users.OrganizerB
  if (organizers.length < 2) throw new Error('Two organizers are required')

  await Event.findOneAndUpdate(
    { code: 'SEEDW1' },
    {
      $set: {
        code: 'SEEDW1',
        title: 'Open Seed Workshop',
        description: 'Seeded open workshop',
        format: 'Workshop',
        capacity: 20,
        fee: 0,
        opening: new Date(now.getTime() - 60 * 60 * 1000),
        closing: new Date(now.getTime() + 24 * 60 * 60 * 1000),
        published: true,
        ownerId: workshopOwner._id,
      },
    },
    { upsert: true, new: true },
  )
  await Event.findOneAndUpdate(
    { code: 'SEEDC1' },
    {
      $set: {
        code: 'SEEDC1',
        title: 'Open Seed Competition',
        description: 'Seeded open competition',
        format: 'Competition',
        capacity: 20,
        fee: 0,
        opening: new Date(now.getTime() - 60 * 60 * 1000),
        closing: new Date(now.getTime() + 24 * 60 * 60 * 1000),
        published: true,
        ownerId: competitionOwner._id,
        judges: judges.map((judge) => judge._id),
      },
    },
    { upsert: true, new: true },
  )
  await mongoose.disconnect()
  return { adminEmail, participantEmail, organizers: organizers.map((user) => user.email), judges: judgeCredentials.filter((judge) => judge.email).map((judge) => judge.email) }
}

if (require.main === module) {
  seed().catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
}

module.exports = seed
