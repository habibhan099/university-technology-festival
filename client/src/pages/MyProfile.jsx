import { useEffect, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import DashboardShell from '../components/DashboardShell'
import { apiRequest } from '../services/api'

export default function MyProfile() {
  const { updateUser } = useAuth()
  const [form, setForm] = useState({ name: '', university: '' })
  const [email, setEmail] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    apiRequest('/auth/me')
      .then((profile) => {
        setForm({ name: profile.name, university: profile.university })
        setEmail(profile.email)
      })
      .catch((requestError) => setError(requestError.message))
  }, [])

  const submit = async (event) => {
    event.preventDefault()
    setError('')
    setMessage('')
    try {
      const profile = await apiRequest('/users/profile', {
        method: 'PUT',
        body: JSON.stringify(form),
      })
      updateUser(profile)
      setMessage('Profile updated.')
    } catch (requestError) {
      setError(requestError.message)
    }
  }

  return (
    <DashboardShell
      eyebrow="Participant workspace"
      title="My Profile"
      description="Update only your name and university information."
    >
      <section className="form-panel">
        <form className="stack" onSubmit={submit}>
          <label>Name<input required value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></label>
          <label>University<input required value={form.university} onChange={(event) => setForm({ ...form, university: event.target.value })} /></label>
          <label>Email<input value={email} readOnly /></label>
          {error && <p className="error">{error}</p>}
          {message && <p className="success">{message}</p>}
          <button className="button" type="submit">Save</button>
        </form>
      </section>
    </DashboardShell>
  )
}