const mongoose = require('mongoose')

const participantAllowanceSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    confirmedCount: { type: Number, min: 0, max: 5, default: 0, required: true },
    scheduleVersion: { type: Number, default: 0 },
  },
  { timestamps: true },
)

module.exports =
  mongoose.models.ParticipantAllowance ||
  mongoose.model('ParticipantAllowance', participantAllowanceSchema)
