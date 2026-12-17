function isValidEmail(value) {
  if (typeof value !== 'string' || value.length > 254) return false
  const parts = value.split('@')
  if (parts.length !== 2) return false

  const [local, domain] = parts
  if (
    !local ||
    local.length > 64 ||
    local.startsWith('.') ||
    local.endsWith('.') ||
    local.includes('..') ||
    !/^[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+$/i.test(local)
  ) {
    return false
  }

  if (!domain || domain.length > 253) return false
  const labels = domain.split('.')
  return labels.length > 1 &&
    labels[labels.length - 1].length >= 2 &&
    /[A-Z]/i.test(labels[labels.length - 1]) &&
    labels.every((label) =>
    label.length > 0 &&
    label.length <= 63 &&
    /^[A-Z0-9](?:[A-Z0-9-]*[A-Z0-9])?$/i.test(label),
  )
}

module.exports = { isValidEmail }
