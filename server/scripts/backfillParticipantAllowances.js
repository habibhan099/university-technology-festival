const mongoose = require('mongoose')
const ParticipantAllowance = require('../models/ParticipantAllowance')
const Registration = require('../models/Registration')

async function backfill(uri) {
  await mongoose.connect(uri)
  const users = await Registration.distinct('roster', { status: 'Confirmed' })
  for (const userId of users) {
    const count = await Registration.countDocuments({
      status: 'Confirmed',
      roster: userId,
    })
    await ParticipantAllowance.updateOne(
      { userId },
      { $set: { confirmedCount: Math.min(count, 5) } },
      { upsert: true },
    )
  }
  await mongoose.disconnect()
}

if (require.main === module) {
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is required')
  backfill(process.env.MONGODB_URI).catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
}

module.exports = backfill
