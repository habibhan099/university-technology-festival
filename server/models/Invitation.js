const mongoose = require('mongoose')

const invitationSchema = new mongoose.Schema(
  {
    eventId: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', required: true },
    teamId: { type: mongoose.Schema.Types.ObjectId, ref: 'Team', required: true },
    senderId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    recipientId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    status: { type: String, enum: ['Pending', 'Accepted', 'Declined', 'Revoked', 'Expired'], default: 'Pending' },
    outcome: { type: String, enum: ['Accepted', 'Declined', 'Revoked', 'Expired'] },
    respondedAt: Date,
  },
  { timestamps: true },
)

invitationSchema.index({ eventId: 1, teamId: 1, recipientId: 1 })
invitationSchema.index(
  { eventId: 1, teamId: 1, recipientId: 1, status: 1 },
  { unique: true, partialFilterExpression: { status: 'Pending' } },
)

module.exports = mongoose.models.Invitation || mongoose.model('Invitation', invitationSchema)
