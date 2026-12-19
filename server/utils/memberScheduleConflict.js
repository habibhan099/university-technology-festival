const Event = require('../models/Event')
const Registration = require('../models/Registration')
async function memberScheduleConflict(event, memberIds, session) {
  if (!event.festivalDay || !event.sessionStart || !event.sessionEnd) return false
  const otherEvents = await Event.find({
    _id: { $ne: event._id }, festivalDay: event.festivalDay,
    venueId: { $ne: null }, cancelledAt: null,
    sessionStart: { $lt: event.sessionEnd }, sessionEnd: { $gt: event.sessionStart },
  }).select('_id').session(session)
  if (!otherEvents.length) return false
  return Boolean(await Registration.exists({
    eventId: { $in: otherEvents.map(x => x._id) },
    status: 'Confirmed',
    $or: [{ roster: { $in: memberIds } }, { participantId: { $in: memberIds } }],
  }).session(session))
}
module.exports = { memberScheduleConflict }
