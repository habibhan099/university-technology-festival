const mongoose = require('mongoose')

const registrationSchema = new mongoose.Schema(
  {
    eventId: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', required: true },
    participantId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    paymentStatus: {
      type: String,
      enum: ['NotRequired', 'Unpaid'],
      required: true,
    },
  },
  { timestamps: true },
)

registrationSchema.index({ eventId: 1, participantId: 1 }, { unique: true })

module.exports = mongoose.models.Registration || mongoose.model('Registration', registrationSchema)
