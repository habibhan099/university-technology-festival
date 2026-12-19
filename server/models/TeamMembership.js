const mongoose = require('mongoose')

const teamMembershipSchema = new mongoose.Schema(
  {
    team: { type: mongoose.Schema.Types.ObjectId, ref: 'Team', required: true },
    competition: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', required: true },
    member: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    active: { type: Boolean, required: true, default: true },
  },
  { timestamps: true },
)

teamMembershipSchema.index(
  { competition: 1, member: 1 },
  { unique: true, partialFilterExpression: { active: true } },
)

module.exports = mongoose.models.TeamMembership || mongoose.model('TeamMembership', teamMembershipSchema)
