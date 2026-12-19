const mongoose = require('mongoose')

const entryMemberSchema = new mongoose.Schema(
  {
    entry: { type: mongoose.Schema.Types.ObjectId, ref: 'Registration', required: true },
    event: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', required: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    active: { type: Boolean, required: true, default: true },
  },
  { timestamps: true },
)

entryMemberSchema.index(
  { event: 1, user: 1 },
  {
    unique: true,
    partialFilterExpression: { active: true },
  },
)

module.exports = mongoose.models.EntryMember || mongoose.model('EntryMember', entryMemberSchema)
