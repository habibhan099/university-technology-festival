function createLoginRateLimiter({
  limit = 10,
  windowMs = 15 * 60 * 1000,
  now = () => Date.now(),
} = {}) {
  const failuresByKey = new Map()

  function recentFailures(key) {
    const cutoff = now() - windowMs
    const recent = (failuresByKey.get(key) || []).filter((timestamp) => timestamp > cutoff)
    if (recent.length) failuresByKey.set(key, recent)
    else failuresByKey.delete(key)
    return recent
  }

  function middleware(req, res, next) {
    const key = req.ip || req.socket?.remoteAddress || 'unknown'
    const failures = recentFailures(key)
    if (failures.length >= limit) {
      const retryAfter = Math.max(1, Math.ceil((failures[0] + windowMs - now()) / 1000))
      res.set('Retry-After', String(retryAfter))
      return res.status(429).json({ message: 'Too many sign-in attempts. Please try again later.' })
    }
    req.loginRateLimitKey = key
    return next()
  }

  function recordFailure(key) {
    if (!key) return
    failuresByKey.set(key, [...recentFailures(key), now()])
  }

  function clearFailures(key) {
    if (key) failuresByKey.delete(key)
  }

  return { middleware, recordFailure, clearFailures }
}

module.exports = createLoginRateLimiter()
module.exports.createLoginRateLimiter = createLoginRateLimiter
