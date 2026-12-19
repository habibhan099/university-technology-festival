const Notification = require('../models/Notification')

function noticeDedupeKey(recipientId, entryOrInvitationId, action) {
  return `${recipientId}:${entryOrInvitationId || 'none'}:${action}`
}

async function createNotice(session, notice) {
  const dedupeKey = noticeDedupeKey(notice.recipientId, notice.entryId || notice.invitationId, notice.action)
  const existing = await Notification.exists({ dedupeKey }).session(session)
  if (existing) return null
  const [created] = await Notification.create([{
    ...notice,
    dedupeKey,
  }], { session })
  return created
}

module.exports = { noticeDedupeKey, createNotice }
