const mongoose = require('mongoose')

const eventSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, unique: true },
    title: { type: String, required: true },
    description: { type: String, required: true },
    format: { type: String, enum: ['Workshop', 'Competition'], required: true },
    capacity: { type: Number, min: 1, max: 30, required: true },
    fee: { type: Number, min: 0, max: 6500, required: true },
    opening: { type: Date, required: true },
    closing: { type: Date, required: true },
    registeredCount: { type: Number, min: 0, default: 0 },
    published: { type: Boolean, default: false },
    ownerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true },
)

module.exports = mongoose.models.Event || mongoose.model('Event', eventSchema)
