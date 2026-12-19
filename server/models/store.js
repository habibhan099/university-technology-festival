const bcrypt = require('bcryptjs')
const mongoose = require('mongoose')
const Festival = require('./Festival')
const User = require('./User')
const Event = require('./Event')
const Registration = require('./Registration')
const Venue = require('./Venue')
const Payment = require('./Payment')
const Attendance = require('./Attendance')
const Evaluation = require('./Evaluation')
const Appeal = require('./Appeal')
const AuditLog = require('./AuditLog')
const EntryMember = require('./EntryMember')
const TeamMembership = require('./TeamMembership')
const Invitation = require('./Invitation')
const Notification = require('./Notification')
const ParticipantAllowance = require('./ParticipantAllowance')
const Team = require('./Team')
const WaitSequence = require('./WaitSequence')
const RevokedToken = require('./RevokedToken')

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase()
}

function publicUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    ...(user.university ? { university: user.university } : {}),
    ...(user.academicDivision ? { academicDivision: user.academicDivision } : {}),
  }
}

async function initializeStore() {
  if (!process.env.MONGODB_URI) {
    throw new Error('MONGODB_URI must be set to connect to MongoDB Atlas.')
  }

  await mongoose.connect(process.env.MONGODB_URI)
  await Promise.all([Festival, User, Event, Registration, Venue, Payment, Attendance, Evaluation, Appeal, AuditLog, EntryMember, TeamMembership, Invitation, Notification, ParticipantAllowance, Team, WaitSequence, RevokedToken].map((model) => model.init()))

  await Festival.findByIdAndUpdate(
    'festival',
    {
      $setOnInsert: {
        title: 'University Technology Festival',
        firstDate: '2026-01-01',
        clock: '2025-12-01T00:00:00.000Z',
        datesLocked: false,
      },
    },
    { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
  )

  if (process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD) {
    const email = normalizeEmail(process.env.ADMIN_EMAIL)
    if (!await User.exists({ email })) {
      await User.create({
        name: 'Administrator',
        email,
        passwordHash: await bcrypt.hash(process.env.ADMIN_PASSWORD, 10),
        role: 'Admin',
      })
    }
  }
}

module.exports = {
  initializeStore,
  getFestival: () => Festival.findById('festival'),
  normalizeEmail,
  publicUser,
}
