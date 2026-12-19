const mongoose = require('mongoose')
const Registration = require('../models/Registration')
const WaitSequence = require('../models/WaitSequence')
const User = require('../models/User')

async function backfill(uri) {
  await mongoose.connect(uri)
  const events = await Registration.distinct('eventId', { status: 'Waiting', waitSeq: { $exists: false } })
  let sequence = 0
  for (const eventId of events) {
    const rows = await Registration.find({ eventId, status: 'Waiting', waitSeq: { $exists: false } })
      .sort({ submittedAt: 1, _id: 1 })
    for (const row of rows) {
      sequence += 1
      const roster = row.roster?.length ? row.roster : (row.participantId ? [row.participantId] : [])
      const users = await User.find({ _id: { $in: roster } }).select('_id name')
      const captainId = row.captainAtSubmission || row.originalCaptainId || row.participantId
      const captain = captainId ? await User.findById(captainId).select('name') : null
      await Registration.updateOne({ _id: row._id }, {
        $set: {
          waitSeq: sequence,
          rosterAtSubmission: users.map((user) => ({ userId: user._id, name: user.name })),
          captainAtSubmissionSnapshot: { userId: captainId, name: captain?.name || '' },
        },
      })
    }
  }
  await WaitSequence.findOneAndUpdate(
    { _id: 'global' },
    { $set: { value: sequence } },
    { upsert: true },
  )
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
