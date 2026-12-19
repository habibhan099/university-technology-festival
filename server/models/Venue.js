const mongoose = require('mongoose')
const schema = new mongoose.Schema({ code: { type: String, required: true, unique: true, trim: true, uppercase: true }, name: { type: String, required: true, trim: true }, seats: { type: Number, required: true, min: 1 }, reservationVersion: { type: Number, default: 0 } }, { timestamps: true })
module.exports = mongoose.models.Venue || mongoose.model('Venue', schema)
