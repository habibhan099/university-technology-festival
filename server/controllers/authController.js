const bcrypt = require('bcryptjs')
const jwt = require('jsonwebtoken')
const User = require('../models/User')
const { normalizeEmail, publicUser } = require('../models/store')
const { getSecret } = require('../middleware/auth')
const { isValidEmail } = require('../utils/validation')
const loginRateLimiter = require('../middleware/loginRateLimiter')
const RevokedToken = require('../models/RevokedToken')
const { hashToken } = require('../utils/token')

function createToken(user) {
  return jwt.sign({ id: user.id }, getSecret(), { expiresIn: '1d' })
}

function validateRegistration(body) {
  const name = String(body.name || '').trim()
  const email = normalizeEmail(body.email)
  const password = String(body.password || '')
  const university = String(body.university || '').trim()
  const academicDivision = String(body.academicDivision || '').trim()
  const requestedRole = 'Participant'

  if (!name || !email || !password || !university ||
      !['A', 'B', 'C'].includes(academicDivision)) {
    return { error: 'All registration fields are required and the academic division must be A, B, or C.' }
  }
  if (!isValidEmail(email)) return { error: 'A valid email address is required.' }
  return { name, email, password, university, academicDivision, role: requestedRole }
}

async function register(req, res) {
  const values = validateRegistration(req.body)
  if (values.error) return res.status(400).json({ message: values.error })
  if (values.password.length < 8 || values.password.length > 128) {
    return res.status(400).json({ message: 'Password must contain between 8 and 128 characters.' })
  }
  try {
    const user = await User.create({
      name: values.name,
      email: values.email,
      passwordHash: await bcrypt.hash(values.password, 10),
      role: 'Participant',
      university: values.university,
      academicDivision: values.academicDivision,
    })
    return res.status(201).json({ token: createToken(user), user: publicUser(user) })
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ message: 'Email is already registered.' })
    throw error
  }
}


async function signIn(req, res) {
  const email = normalizeEmail(req.body.email)
  const password = String(req.body.password || '')
  if (!isValidEmail(email) || !password) {
    return res.status(400).json({ message: 'A valid email and password are required.' })
  }

  const user = await User.findOne({ email })
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
    loginRateLimiter.recordFailure(req.loginRateLimitKey)
    return res.status(401).json({ message: 'Sign in details are invalid.' })
  }
  loginRateLimiter.clearFailures(req.loginRateLimitKey)
  return res.json({ token: createToken(user), user: publicUser(user) })
}

function me(req, res) {
  return res.json(publicUser(req.user))
}

async function logout(req, res) {
  const expiresAt = new Date(req.authPayload.exp * 1000)
  await RevokedToken.updateOne(
    { tokenHash: hashToken(req.authToken) },
    { $setOnInsert: { expiresAt } },
    { upsert: true, runValidators: true },
  )
  return res.json({ message: 'Signed out.' })
}

module.exports = { register, signIn, me, logout, validateRegistration }
