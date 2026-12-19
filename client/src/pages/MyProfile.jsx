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
  const [division, setDivision] = useState('')
  const [history, setHistory] = useState([])
  const [allowance, setAllowance] = useState(null)

  useEffect(() => {
    apiRequest('/auth/me')
      .then((profile) => {
        setForm({ name: profile.name, university: profile.university })
        setEmail(profile.email)
        setDivision(profile.academicDivision || '')
      })
      .catch((requestError) => setError(requestError.message))
    apiRequest('/registrations/mine')
      .then((data) => {
        setHistory(data.history || [])
        setAllowance(data.remainingAllowance)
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
          <label>Division<input value={division} readOnly /></label>
          {error && <p className="error">{error}</p>}
          {message && <p className="success">{message}</p>}
          <button className="button" type="submit">Save</button>
        </form>
      </section>
      {allowance !== null && <section className="panel"><h2>Confirmed allowance</h2><p>{allowance} of 5 places remaining.</p></section>}
      <section className="panel">
        <h2>Registration history</h2>
        {history.map((entry) => (
          <article key={entry.entryId}>
            <strong>{entry.eventCode} — {entry.entryId}</strong>
            <p>Roster: {(entry.rosterAtSubmission || []).map((member) => member.name).join(', ')}</p>
            <p>Captain: {entry.captainAtSubmission?.name || '—'}</p>
            <p>Submitted: {entry.submittedAt ? new Date(entry.submittedAt).toLocaleString() : '—'}</p>
            <p>Confirmed: {entry.confirmedAt ? new Date(entry.confirmedAt).toLocaleString() : '—'}</p>
            <p>Status: {entry.status}</p>
          </article>
        ))}
        {!history.length && <p>No registration history.</p>}
      </section>
    </DashboardShell>
  )
}