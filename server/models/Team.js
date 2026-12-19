const mongoose = require('mongoose')

const teamSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    eventId: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', required: true },
    captainId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    memberIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true }],
    status: { type: String, enum: ['Open', 'Locked'], default: 'Open' },
  },
  { timestamps: true },
)

teamSchema.index({ eventId: 1, captainId: 1 })

module.exports = mongoose.models.Team || mongoose.model('Team', teamSchema)
