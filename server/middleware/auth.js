const jwt = require('jsonwebtoken')
const mongoose = require('mongoose')
const User = require('../models/User')
const RevokedToken = require('../models/RevokedToken')
const { normalizeEmail } = require('../models/store')
const { hashToken } = require('../utils/token')

function getSecret() {
  if (!process.env.JWT_SECRET) {
    throw new Error('JWT_SECRET must be configured.')
  }
  return process.env.JWT_SECRET
}

async function authenticate(req, res, next) {
  const header = req.headers.authorization || ''
  const token = header.startsWith('Bearer ') ? header.slice(7) : ''

  if (!token) {
    return res.status(401).json({ message: 'Authentication is required.' })
  }

  try {
    const payload = jwt.verify(token, getSecret())
    if (!mongoose.isValidObjectId(payload.id)) {
      return res.status(401).json({ message: 'Authentication is invalid.' })
    }
    if (await RevokedToken.exists({ tokenHash: hashToken(token) })) {
      return res.status(401).json({ message: 'Authentication is invalid.' })
    }
    const user = await User.findById(payload.id)
    if (!user) {
      return res.status(401).json({ message: 'Authentication is invalid.' })
    }
    req.user = user
    req.authToken = token
    req.authPayload = payload
    return next()
  } catch (error) {
    if (error.name !== 'JsonWebTokenError' && error.name !== 'TokenExpiredError') throw error
    return res.status(401).json({ message: 'Authentication is invalid.' })
  }
}

async function optionalAuthenticate(req, res, next) {
  const header = req.headers.authorization || ''
  const token = header.startsWith('Bearer ') ? header.slice(7) : ''
  if (!token) return next()

  try {
    const payload = jwt.verify(token, getSecret())
    if (!mongoose.isValidObjectId(payload.id)) return next()
    if (await RevokedToken.exists({ tokenHash: hashToken(token) })) return next()
    const user = await User.findById(payload.id)
    if (user) req.user = user
  } catch (error) {
    if (error.name !== 'JsonWebTokenError' && error.name !== 'TokenExpiredError') throw error
    req.user = null
  }
  return next()
}

function authorize(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ message: 'Access is not allowed.' })
    }
    return next()
  }
}

module.exports = {
  authenticate,
  optionalAuthenticate,
  authorize,
  getSecret,
  normalizeEmail,
}
