const configuredApiUrl = String(import.meta.env.VITE_API_URL || '').trim()
const localApiUrl = 'http://localhost:5000/api'
const configuredProductionApiUrl =
  import.meta.env.PROD &&
  configuredApiUrl &&
  !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?/i.test(configuredApiUrl)
    ? configuredApiUrl.replace(/\/$/, '')
    : ''

const API_URL = import.meta.env.PROD
  ? configuredProductionApiUrl || '/api'
  : configuredApiUrl || localApiUrl

export async function apiRequest(path, options = {}) {
  const token = localStorage.getItem('festival_token')
  const headers = {
    Accept: 'application/json',
    ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers || {}),
  }

  const response = await fetch(`${API_URL}${path}`, {
    ...options,
    headers,
  })
  const data = await response.json().catch(() => ({}))

  if (!response.ok) {
    const error = new Error(data.message || 'The request could not be completed.')
    error.status = response.status
    throw error
  }

  return data
}
