const mongoose = require('mongoose')

const waitSequenceSchema = new mongoose.Schema(
  {
    _id: { type: String, required: true },
    value: { type: Number, default: 0, required: true },
  },
  { timestamps: true },
)

module.exports = mongoose.models.WaitSequence || mongoose.model('WaitSequence', waitSequenceSchema)
