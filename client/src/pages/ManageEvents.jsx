import { useEffect, useState } from 'react'
import DashboardShell from '../components/DashboardShell'
import { apiRequest } from '../services/api'
import { formatDateTime, toInputDateTime } from '../utils/format'

const emptyForm = {
  code: '',
  title: '',
  description: '',
  format: 'Workshop',
  capacity: 1,
  fee: 0,
  opening: '',
  closing: '',
}

export default function ManageEvents() {
  const [events, setEvents] = useState([])
  const [form, setForm] = useState(emptyForm)
  const [editingCode, setEditingCode] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  const load = () => {
    apiRequest('/events/mine')
      .then((data) => setEvents(data.events))
      .catch((requestError) => setError(requestError.message))
  }

  useEffect(load, [])

  const edit = (event) => {
    setEditingCode(event.code)
    setForm({
      code: event.code,
      title: event.title,
      description: event.description,
      format: event.format,
      capacity: event.capacity,
      fee: event.fee,
      opening: toInputDateTime(event.opening),
      closing: toInputDateTime(event.closing),
    })
  }

  const submit = async (submitEvent) => {
    submitEvent.preventDefault()
    setError('')
    setMessage('')
    const body = {
      ...form,
      capacity: Number(form.capacity),
      fee: Number(form.fee),
    }
    try {
      if (editingCode) {
        await apiRequest(`/events/${editingCode}`, {
          method: 'PUT',
          body: JSON.stringify(body),
        })
      } else {
        await apiRequest('/events', {
          method: 'POST',
          body: JSON.stringify(body),
        })
      }
      setEditingCode('')
      setForm(emptyForm)
      setMessage('Event saved.')
      load()
    } catch (requestError) {
      setError(requestError.message)
    }
  }

  const publish = async (code, published) => {
    setError('')
    try {
      await apiRequest(`/events/${code}/${published ? 'unpublish' : 'publish'}`, { method: 'PUT' })
      setMessage(published ? 'Event unpublished.' : 'Event published.')
      load()
    } catch (requestError) {
      setError(requestError.message)
    }
  }

  const selected = events.find((event) => event.code === editingCode)
  const lockedFields = selected?.published && selected.state !== 'Upcoming'

  return (
    <DashboardShell
      eyebrow="Organizer workspace"
      title="Manage Events"
      description="Create, edit, publish, and unpublish your own events."
    >
      <form className="form-panel stack" onSubmit={submit}>
        <div className="form-grid">
          <label>Event code<input required readOnly={Boolean(editingCode)} value={form.code} onChange={(event) => setForm({ ...form, code: event.target.value.toUpperCase() })} /></label>
          <label>Title<input required value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} /></label>
          <label>Format<select disabled={lockedFields} value={form.format} onChange={(event) => setForm({ ...form, format: event.target.value })}><option>Workshop</option><option>Competition</option></select></label>
          <label>Capacity<input required disabled={lockedFields} type="number" min="1" max="30" step="1" value={form.capacity} onChange={(event) => setForm({ ...form, capacity: event.target.value })} /></label>
          <label>Fee<input required disabled={lockedFields} type="number" min="0" max="6500" step="1" value={form.fee} onChange={(event) => setForm({ ...form, fee: event.target.value })} /></label>
          <label>Registration opening<input required disabled={lockedFields} type="datetime-local" value={form.opening} onChange={(event) => setForm({ ...form, opening: event.target.value })} /></label>
          <label>Registration closing<input required disabled={lockedFields} type="datetime-local" value={form.closing} onChange={(event) => setForm({ ...form, closing: event.target.value })} /></label>
          <label>Description<textarea required value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} /></label>
        </div>
        {error && <p className="error">{error}</p>}
        {message && <p className="success">{message}</p>}
        <div className="actions">
          <button className="button" type="submit">{editingCode ? 'Save' : 'Create Event'}</button>
          {editingCode && <button className="button secondary" type="button" onClick={() => { setEditingCode(''); setForm(emptyForm) }}>Cancel</button>}
        </div>
      </form>
      <div className="section-heading"><div><h2>My events</h2><p>Events owned by your organizer account.</p></div></div>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Code</th><th>Title</th><th>Format</th><th>Fee</th><th>Closing</th><th>State</th><th>Actions</th></tr></thead>
          <tbody>
            {events.map((event) => (
              <tr key={event.code}>
                <td>{event.code}</td><td>{event.title}</td><td>{event.format}</td><td>{event.fee}</td>
                <td>{formatDateTime(event.closing)}</td>                <td><span className={`status-badge status-${event.published ? event.state.toLowerCase() : 'draft'}`}>{event.published ? event.state : 'Draft'}</span></td>
                <td><div className="actions"><button className="button secondary" type="button" onClick={() => edit(event)}>Edit</button><button className="button secondary" type="button" onClick={() => publish(event.code, event.published)}>{event.published ? 'Unpublish' : 'Publish'}</button></div></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </DashboardShell>
  )
}