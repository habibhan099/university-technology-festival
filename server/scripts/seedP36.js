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

  const accounts = [
    [adminEmail, adminPassword, 'Administrator', 'Admin'],
    [organizerAEmail, organizerAPassword, 'Organizer A', 'Organizer'],
    [organizerBEmail, organizerBPassword, 'Organizer B', 'Organizer'],
    [participantEmail, participantPassword, 'Participant', 'Participant'],
  ]
  const users = {}
  for (const [email, password, name, role] of accounts) {
    const normalized = email.trim().toLowerCase()
    let user = await User.findOne({ email: normalized })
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
  const participant = await User.findOne({ role: 'Participant', email: participantEmail.trim().toLowerCase() })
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

  await Festival.findByIdAndUpdate(
    'festival',
    {
      $setOnInsert: {
        title: 'University Technology Festival',
        firstDate: '2026-01-02',
        clock: '2026-01-01T18:00:00.000Z',
        datesLocked: false,
      },
    },
    { upsert: true },
  )
  const festival = await Festival.findById('festival')
  const now = new Date(festival.clock)
  const workshopOwner = organizers[0]
  const competitionOwner = organizers[1]
  if (organizers.length < 2) throw new Error('Two organizers are required')

  await Event.findOneAndUpdate(
    { code: 'SEEDW1' },
    {
      $setOnInsert: {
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
    { upsert: true },
  )
  await Event.findOneAndUpdate(
    { code: 'SEEDC1' },
    {
      $setOnInsert: {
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
      },
    },
    { upsert: true },
  )
  await mongoose.disconnect()
  return { adminEmail, participantEmail, organizers: organizers.map((user) => user.email) }
}

if (require.main === module) {
  seed().catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
}

module.exports = seed
