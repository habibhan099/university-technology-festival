function getRuntimeConfig(env = process.env) {
  const jwtSecret = String(env.JWT_SECRET || '')
  if (!jwtSecret) {
    throw new Error('JWT_SECRET must be configured.')
  }
  if (env.NODE_ENV === 'production' &&
      (Buffer.byteLength(jwtSecret, 'utf8') < 32 || new Set(jwtSecret).size < 16)) {
    throw new Error('JWT_SECRET must be a strong, random secret of at least 32 bytes in production.')
  }

  if (env.NODE_ENV !== 'production') {
    return { corsOrigin: true }
  }

  if (!env.FRONTEND_URL) {
    throw new Error('FRONTEND_URL must be configured in production.')
  }

  let frontendUrl
  try {
    frontendUrl = new URL(env.FRONTEND_URL)
  } catch {
    throw new Error('FRONTEND_URL must be a valid absolute URL.')
  }
  if (frontendUrl.protocol !== 'https:' && env.FRONTEND_URL !== 'http://localhost:5173') {
    throw new Error('FRONTEND_URL must use HTTPS in production.')
  }
  const frontendOrigin = frontendUrl.origin
  if (frontendOrigin === 'null') {
    throw new Error('FRONTEND_URL must use a supported web origin.')
  }

  return { corsOrigin: frontendOrigin }
}

module.exports = { getRuntimeConfig }
