const mongoose = require('mongoose')
const schema = new mongoose.Schema({ eventId: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', unique: true, required: true }, openedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true }, openedAt: { type: Date, required: true }, snapshot: [{ entryId: mongoose.Schema.Types.ObjectId, userId: mongoose.Schema.Types.ObjectId, name: String, decision: { type: String, enum: ['Present','Absent'] } }], finalizedAt: Date }, { timestamps: true })
module.exports = mongoose.models.Attendance || mongoose.model('Attendance', schema)
