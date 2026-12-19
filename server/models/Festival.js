const mongoose = require('mongoose')

const festivalSchema = new mongoose.Schema(
  {
    _id: { type: String, default: 'festival' },
    title: { type: String, required: true },
    firstDate: { type: String, required: true },
    clock: { type: Date, required: true },
    datesLocked: { type: Boolean, default: false },
    processedClosingEventIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Event' }],
  },
  { timestamps: true },
)

module.exports = mongoose.models.Festival || mongoose.model('Festival', festivalSchema)
