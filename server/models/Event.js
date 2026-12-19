const mongoose = require('mongoose')

const eventSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, unique: true },
    title: { type: String, required: true },
    description: { type: String, required: true },
    format: { type: String, enum: ['Workshop', 'Competition'], required: true },
    capacity: { type: Number, min: 1, required: true },
    fee: { type: Number, min: 0, required: true },
    opening: { type: Date, required: true },
    closing: { type: Date, required: true },
    registeredCount: { type: Number, min: 0, default: 0 },
    published: { type: Boolean, default: false },
    ownerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    venueId: { type: mongoose.Schema.Types.ObjectId, ref: 'Venue' },
    festivalDay: { type: Number, min: 1, max: 3 },
    sessionStart: String,
    sessionEnd: String,
    scheduleVersion: { type: Number, default: 0 },
    cancelledAt: Date,
    cancellationReason: String,
    attendanceOpenedAt: Date,
    attendanceFinalizedAt: Date,
    judges: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    resultsPublishedAt: Date,
    rankingVersion: { type: Number, default: 0 },
    evaluationVersion: { type: Number, default: 0 },
    rankingHistory: [{ version: Number, publishedAt: Date, ranking: mongoose.Schema.Types.Mixed }],
    publishedRanking: mongoose.Schema.Types.Mixed,
  },
  { timestamps: true },
)

module.exports = mongoose.models.Event || mongoose.model('Event', eventSchema)
