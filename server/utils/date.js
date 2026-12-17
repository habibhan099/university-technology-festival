function isValidCalendarDate(year, month, day) {
  if (!Number.isInteger(year) || year < 1 || year > 9999) return false
  if (!Number.isInteger(month) || month < 1 || month > 12) return false
  const monthLengths = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
  const maxDay = month === 2 && leapYear ? 29 : monthLengths[month - 1]
  return Number.isInteger(day) && day >= 1 && day <= maxDay
}

function parsePakistanDateTime(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(String(value || ''))
  if (!match) return null
  const [, yearText, monthText, dayText, hourText, minuteText] = match
  const year = Number(yearText)
  const month = Number(monthText)
  const day = Number(dayText)
  const hour = Number(hourText)
  const minute = Number(minuteText)
  if (!isValidCalendarDate(year, month, day) ||
      !Number.isInteger(hour) || hour < 0 || hour > 23 ||
      !Number.isInteger(minute) || minute < 0 || minute > 59) {
    return null
  }
  const iso = `${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:00+05:00`
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return null
  return date
}

function parsePakistanDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''))
  if (!match) return null
  if (!isValidCalendarDate(Number(match[1]), Number(match[2]), Number(match[3]))) return null
  const date = new Date(`${value}T00:00:00+05:00`)
  return Number.isNaN(date.getTime()) ? null : date
}

function addDays(date, days) {
  return new Date(date.getTime() + days * 24 * 60 * 60 * 1000)
}

function getFestivalEnd(firstDate) {
  const thirdDay = addDays(parsePakistanDate(firstDate), 2)
  return new Date(thirdDay.getTime() + 23 * 60 * 60 * 1000 + 59 * 60 * 1000)
}

module.exports = {
  isValidCalendarDate,
  parsePakistanDateTime,
  parsePakistanDate,
  addDays,
  getFestivalEnd,
}
