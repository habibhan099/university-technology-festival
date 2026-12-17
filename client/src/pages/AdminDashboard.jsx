import { useEffect, useState } from 'react'
import DashboardShell from '../components/DashboardShell'
import { apiRequest } from '../services/api'
import { toInputDateTime } from '../utils/format'

export default function AdminDashboard() {
  const [festival, setFestival] = useState(null)
  const [festivalForm, setFestivalForm] = useState({ title: '', firstDate: '', clock: '' })
  const [accountTotals, setAccountTotals] = useState({})
  const [eventTotals, setEventTotals] = useState({ Draft: 0, Upcoming: 0, Open: 0, Closed: 0 })
  const [userForm, setUserForm] = useState({ name: '', email: '', password: '', role: 'Organizer' })
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  const load = () => {
    Promise.all([
      apiRequest('/festival'),
      apiRequest('/users/totals'),
      apiRequest('/events/all'),
    ])
      .then(([festivalData, totalsData, eventData]) => {
        setFestival(festivalData)
        setFestivalForm({
          title: festivalData.title,
          firstDate: festivalData.firstDate,
          clock: toInputDateTime(festivalData.clock),
        })
        setAccountTotals(totalsData)
        setEventTotals(eventData.counts)
      })
      .catch((requestError) => setError(requestError.message))
  }

  useEffect(load, [])

  const saveConfig = async (event) => {
    event.preventDefault()
    setError('')
    setMessage('')
    try {
      await apiRequest('/festival/config', {
        method: 'PUT',
        body: JSON.stringify(festivalForm),
      })
      setMessage('Festival configuration saved.')
      load()
    } catch (requestError) {
      setError(requestError.message)
    }
  }

  const advanceClock = async (event) => {
    event.preventDefault()
    setError('')
    setMessage('')
    try {
      await apiRequest('/festival/clock', {
        method: 'PUT',
        body: JSON.stringify({ clock: festivalForm.clock }),
      })
      setMessage('Clock advanced.')
      load()
    } catch (requestError) {
      setError(requestError.message)
    }
  }

  const createUser = async (event) => {
    event.preventDefault()
    setError('')
    setMessage('')
    try {
      await apiRequest('/users', {
        method: 'POST',
        body: JSON.stringify(userForm),
      })
      setUserForm({ name: '', email: '', password: '', role: 'Organizer' })
      setMessage('User created.')
      load()
    } catch (requestError) {
      setError(requestError.message)
    }
  }

  return (
    <DashboardShell
      eyebrow="Admin workspace"
      title="Admin Dashboard"
      description="Configure the festival, control the stored clock, and manage account totals."
    >
      {error && <p className="error">{error}</p>}
      {message && <p className="success">{message}</p>}
      <div className="card-grid">
        {['Participant', 'Organizer', 'Judge', 'Admin'].map((role) => (
          <article className="stat-card" key={role}><h2>{role}</h2><p>{accountTotals[role] || 0}</p></article>
        ))}
        {['Draft', 'Upcoming', 'Open', 'Closed'].map((state) => (
          <article className={`stat-card ${state.toLowerCase()}`} key={state}><h2>{state} events</h2><p>{eventTotals[state] || 0}</p></article>
        ))}
      </div>
      <section className="form-panel" style={{ marginTop: 22 }}>
        <h2>Festival configuration</h2>
        <form className="stack" onSubmit={saveConfig}>
          <label>Festival title<input required value={festivalForm.title} onChange={(event) => setFestivalForm({ ...festivalForm, title: event.target.value })} /></label>
          <label>First date<input required disabled={festival?.datesLocked} type="date" value={festivalForm.firstDate} onChange={(event) => setFestivalForm({ ...festivalForm, firstDate: event.target.value })} /></label>
          <label>Initial clock<input required type="datetime-local" value={festivalForm.clock} onChange={(event) => setFestivalForm({ ...festivalForm, clock: event.target.value })} /></label>
          <button className="button" type="submit">Save</button>
        </form>
      </section>
      <section className="form-panel" style={{ marginTop: 22 }}>
        <h2>Festival clock</h2>
        <form className="stack" onSubmit={advanceClock}>
          <label>Clock<input required type="datetime-local" value={festivalForm.clock} onChange={(event) => setFestivalForm({ ...festivalForm, clock: event.target.value })} /></label>
          <button className="button" type="submit">Advance Clock</button>
        </form>
      </section>
      <section className="form-panel" style={{ marginTop: 22 }}>
        <h2>Create User</h2>
        <form className="stack" onSubmit={createUser}>
          <label>Name<input required value={userForm.name} onChange={(event) => setUserForm({ ...userForm, name: event.target.value })} /></label>
          <label>Email<input required type="email" value={userForm.email} onChange={(event) => setUserForm({ ...userForm, email: event.target.value })} /></label>
          <label>Password<input required type="password" value={userForm.password} onChange={(event) => setUserForm({ ...userForm, password: event.target.value })} /></label>
          <label>Role<select value={userForm.role} onChange={(event) => setUserForm({ ...userForm, role: event.target.value })}><option>Organizer</option><option>Judge</option></select></label>
          <button className="button" type="submit">Create User</button>
        </form>
      </section>
    </DashboardShell>
  )
}