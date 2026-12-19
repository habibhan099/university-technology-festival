const mongoose = require('mongoose')
const Team = require('../models/Team')
const TeamMembership = require('../models/TeamMembership')

async function backfill(uri) {
  await mongoose.connect(uri)
  const teams = await Team.find({})
  for (const team of teams) {
    for (const member of team.memberIds || []) {
      await TeamMembership.updateOne(
        { team: team._id, competition: team.eventId, member },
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
