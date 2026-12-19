const mongoose = require('mongoose')
const ParticipantAllowance = require('../models/ParticipantAllowance')
const Registration = require('../models/Registration')
const User = require('../models/User')

async function backfill(uri) {
  await mongoose.connect(uri)
  try {
    // Count both current roster entries and legacy individual entries that only
    // stored participantId. A single registration is counted once per user.
    const participantIds = await User.distinct('_id', { role: 'Participant' })
    for (const userId of participantIds) {
      const count = await Registration.countDocuments({
        status: 'Confirmed',
        $or: [{ roster: userId }, { participantId: userId }],
      })
      if (count > 5) {
        throw new Error(`Participant ${userId} has ${count} confirmed entries; resolve this legacy over-allocation manually before enabling registration.`)
      }
      await ParticipantAllowance.updateOne(
        { userId },
        { $set: { confirmedCount: count } },
        { upsert: true },
      )
    }
  } finally {
    await mongoose.disconnect()
  }
}

if (require.main === module) {
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is required')
  backfill(process.env.MONGODB_URI).catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
}

module.exports = backfill
