const mongoose = require('mongoose')

function isTransientTransactionError(error) {
  return error?.codeName === 'TransientTransactionError' ||
    error?.errorLabels?.includes?.('TransientTransactionError') ||
    error?.code === 112
}

async function runTransaction(work, options = {}) {
  const attempts = options.attempts || 5
  let lastError

  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const session = await mongoose.startSession()
    try {
      let result
      await session.withTransaction(async () => {
        result = await work(session)
      }, {
        readConcern: { level: 'snapshot' },
        writeConcern: { w: 'majority' },
      })
      return result
    } catch (error) {
      lastError = error
      if (!isTransientTransactionError(error) || attempt === attempts - 1) throw error
    } finally {
      await session.endSession()
    }
  }

  throw lastError
}

module.exports = { isTransientTransactionError, runTransaction }
