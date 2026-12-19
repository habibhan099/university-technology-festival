const mongoose = require('mongoose')
const schema = new mongoose.Schema({ eventId: mongoose.Schema.Types.ObjectId, entryId: mongoose.Schema.Types.ObjectId, actorId: mongoose.Schema.Types.ObjectId, actorRole: String, actorName: String, action: { type: String, required: true }, festivalTime: { type: Date, required: true }, before: mongoose.Schema.Types.Mixed, after: mongoose.Schema.Types.Mixed, details: mongoose.Schema.Types.Mixed }, { timestamps: true })
schema.index({ eventId: 1, createdAt: -1 }); schema.index({ entryId: 1, createdAt: -1 })
module.exports = mongoose.models.AuditLog || mongoose.model('AuditLog', schema)
