const mongoose = require('mongoose')
const { isValidEmail } = require('../utils/validation')

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      validate: { validator: isValidEmail, message: 'A valid email address is required.' },
    },
    passwordHash: { type: String, required: true },
    role: {
      type: String,
      enum: ['Participant', 'Organizer', 'Judge', 'Admin'],
      required: true,
    },
    university: String,
    academicDivision: { type: String, enum: ['A', 'B', 'C'] },
    scheduleVersion: { type: Number, default: 0 },
  },
  { timestamps: true },
)

module.exports = mongoose.models.User || mongoose.model('User', userSchema)
