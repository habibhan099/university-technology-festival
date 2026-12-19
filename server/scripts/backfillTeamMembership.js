const mongoose = require('mongoose')
const Team = require('../models/Team')
const TeamMembership = require('../models/TeamMembership')
const Registration = require('../models/Registration')

async function backfill(uri) {
  await mongoose.connect(uri)
  try {
    const teams = await Team.find({})
    for (const team of teams) {
      const activeEntry = await Registration.findOne({
        teamId: team._id,
        status: { $in: ['Confirmed', 'Waiting', 'Claiming'] },
      }).select('_id')
      const withdrawnHistory = !activeEntry && await Registration.exists({
        teamId: team._id,
        status: { $in: ['Withdrawn', 'Expired'] },
      })

      // An open team with no registration history is an unsubmitted team and
      // needs active membership rows. A team with a withdrawn/expired entry
      // must not have its released memberships reactivated by rerunning this
      // migration. Active submitted teams are safe to backfill.
      if (withdrawnHistory) {
        await TeamMembership.updateMany(
          { team: team._id, competition: team.eventId, active: true },
          { $set: { active: false } },
        )
        continue
      }
      await TeamMembership.updateMany(
        { team: team._id, competition: team.eventId, member: { $nin: team.memberIds || [] }, active: true },
        { $set: { active: false } },
      )
      for (const member of team.memberIds || []) {
        await TeamMembership.updateOne(
          { team: team._id, competition: team.eventId, member },
          { $set: { active: true } },
          { upsert: true },
        )
      }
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
