const mongoose = require('mongoose')
const Registration = require('../models/Registration')
const EntryMember = require('../models/EntryMember')

async function backfill(uri) {
  await mongoose.connect(uri)
  const active = await Registration.find({ status: { $in: ['Confirmed', 'Waiting'] } })
  for (const entry of active) {
    const roster = entry.roster?.length ? entry.roster : (entry.participantId ? [entry.participantId] : [])
    for (const user of roster) {
      await EntryMember.updateOne(
        { entry: entry._id, event: entry.eventId, user },
        { $set: { active: true } },
        { upsert: true },
      )
    }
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
