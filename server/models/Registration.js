const mongoose = require('mongoose')

const registrationSchema = new mongoose.Schema(
  {
    eventId: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', required: true },
    participantId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    teamId: { type: mongoose.Schema.Types.ObjectId, ref: 'Team' },
    type: { type: String, enum: ['Individual', 'Team'], required: true, default: 'Individual' },
    roster: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    activeKey: { type: String },
    originalCaptainId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    status: {
      type: String,
      enum: ['Confirmed', 'Waiting', 'Claiming', 'Withdrawn', 'Expired'],
      default: 'Waiting',
    },
    submittedAt: { type: Date, default: Date.now },
    submissionSeq: { type: Number },
    waitSeq: { type: Number },
    divisionAtSubmission: { type: String, enum: ['A', 'B', 'C'] },
    captainAtSubmission: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    rosterAtSubmission: [{
      userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
      name: { type: String, required: true },
    }],
    captainAtSubmissionSnapshot: {
      userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
      name: String,
    },
    confirmedAt: Date,
    withdrawnAt: Date,
    withdrawalReason: String,
    withdrawnBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    paymentStatus: { type: String, enum: ['NotRequired', 'Unpaid', 'Pending', 'PartiallyPaid', 'Paid', 'RefundDue', 'Refunded'], required: true },
    invoice: { originalFee: Number, discountPercent: Number, charge: Number, confirmedAt: Date, verifiedAmount: { type: Number, default: 0 }, refundEntitlement: { type: Number, default: 0 }, refundedAmount: { type: Number, default: 0 }, voidedBalance: { type: Number, default: 0 } },
    cancellationWithdrawal: { type: Boolean, default: false },
  },
  { timestamps: true },
)

registrationSchema.index({ eventId: 1, participantId: 1 }, { name: 'event_participant_lookup' })
registrationSchema.index({ eventId: 1, status: 1, submittedAt: 1 })
registrationSchema.index({ eventId: 1, roster: 1, status: 1 })
registrationSchema.index({ eventId: 1, status: 1, divisionAtSubmission: 1, waitSeq: 1 })
registrationSchema.index(
  { activeKey: 1 },
  { unique: true, partialFilterExpression: { activeKey: { $exists: true } } },
)

module.exports = mongoose.models.Registration || mongoose.model('Registration', registrationSchema)
