const bcrypt = require('bcryptjs')
const mongoose = require('mongoose')
const Festival = require('./Festival')
const User = require('./User')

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
