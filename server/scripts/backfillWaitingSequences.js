const mongoose = require('mongoose')
const Registration = require('../models/Registration')
const WaitSequence = require('../models/WaitSequence')
const User = require('../models/User')

async function backfill(uri) {
  await mongoose.connect(uri)
  try {
    // Rebuild the festival-wide sequence from original submission time. Existing
    // sequence values break ties where timestamps are identical, preserving the
    // strongest available evidence of the original order. Run in maintenance mode.
    const rows = await Registration.find({}).sort({ submittedAt: 1, submissionSeq: 1, waitSeq: 1, _id: 1 })
    let sequence = 0
    for (const row of rows) {
      sequence += 1
      const updates = { submissionSeq: sequence }
      if (row.status === 'Waiting') updates.waitSeq = sequence

      if (row.status === 'Waiting') {
        const roster = row.roster?.length ? row.roster : (row.participantId ? [row.participantId] : [])
        const users = await User.find({ _id: { $in: roster } }).select('_id name')
        const captainId = row.captainAtSubmission || row.originalCaptainId || row.participantId
        const captain = captainId ? await User.findById(captainId).select('name') : null
        updates.rosterAtSubmission = users.map((user) => ({ userId: user._id, name: user.name }))
        updates.captainAtSubmissionSnapshot = { userId: captainId, name: captain?.name || '' }
      }

      await Registration.updateOne({ _id: row._id }, { $set: updates })
    }

    await WaitSequence.findOneAndUpdate(
      { _id: 'global' },
      { $set: { value: sequence } },
      { upsert: true },
    )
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
