const mongoose = require('mongoose')

const notificationSchema = new mongoose.Schema(
  {
    recipientId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    eventId: { type: mongoose.Schema.Types.ObjectId, ref: 'Event' },
    entryId: { type: mongoose.Schema.Types.ObjectId, ref: 'Registration' },
    invitationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Invitation' },
    action: { type: String, required: true },
    message: { type: String, required: true },
    read: { type: Boolean, default: false },
    dedupeKey: { type: String },
  },
  { timestamps: true },
)

notificationSchema.index({ recipientId: 1, read: 1, createdAt: -1 })
notificationSchema.index({ dedupeKey: 1 }, { unique: true, sparse: true })
notificationSchema.index({ recipientId: 1, createdAt: -1 })

module.exports = mongoose.models.Notification || mongoose.model('Notification', notificationSchema)
