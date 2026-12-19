const bcrypt = require('bcryptjs')
const User = require('../models/User')
const { normalizeEmail, publicUser } = require('../models/store')
const { isValidEmail } = require('../utils/validation')

async function createUser(req, res) {
  const name = String(req.body.name || '').trim()
  const email = normalizeEmail(req.body.email)
  const password = String(req.body.password || '')
  const role = String(req.body.role || '')

  if (!name || !isValidEmail(email) || password.length < 8 || password.length > 128 || !['Organizer', 'Judge'].includes(role)) {
    return res.status(400).json({ message: 'Name, valid email, password (8–128 characters), and a valid role are required.' })
  }
  try {
    const passwordHash = await bcrypt.hash(password, 10)
    const user = await User.create({ name, email, passwordHash, role })
    return res.status(201).json(publicUser(user))
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ message: 'Email is already registered.' })
    }
    throw error
  }
}

async function updateProfile(req, res) {
  const name = String(req.body.name || '').trim()
  const university = String(req.body.university || '').trim()
  if (!name || !university) {
    return res.status(400).json({ message: 'Name and university are required.' })
  }
  req.user.name = name
  req.user.university = university
  await req.user.save()
  return res.json(publicUser(req.user))
}

async function listUsers(req, res) {
  const search = String(req.query.search || '').trim().toLowerCase()
  const role = String(req.query.role || '')
  const filter = {}
  if (role) filter.role = role
  if (search) {
    const escapedSearch = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    filter.$or = [
      { name: { $regex: escapedSearch, $options: 'i' } },
      { email: { $regex: escapedSearch, $options: 'i' } },
    ]
  }
  const users = await User.find(filter)
  return res.json(users.map(publicUser))
}

async function totals(req, res) {
  const values = { Participant: 0, Organizer: 0, Judge: 0, Admin: 0 }
  const users = await User.find({}, 'role')
  users.forEach((user) => {
    values[user.role] += 1
  })
  return res.json(values)
}

module.exports = { createUser, updateProfile, listUsers, totals }
