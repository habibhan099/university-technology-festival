const { roundHalfUp } = require('./festivalRules')
function invoiceFor(event, confirmedAt) {
  const at = new Date(confirmedAt || event.opening).getTime()
  const midpoint = (new Date(event.opening).getTime() + new Date(event.closing).getTime()) / 2
  const discountPercent = at < midpoint ? 25 : 0
  const originalFee = Number(event.fee || 0)
  return { originalFee, discountPercent, charge: roundHalfUp(originalFee * (100 - discountPercent) / 100), confirmedAt: new Date(at), verifiedAmount: 0, refundEntitlement: 0, refundedAmount: 0 }
}
module.exports = { roundHalfUp, invoiceFor }
