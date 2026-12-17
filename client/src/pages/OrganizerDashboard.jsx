import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import DashboardShell from '../components/DashboardShell'
import Icon from '../components/Icons'
import { apiRequest } from '../services/api'
import { formatDateTime, formatFee } from '../utils/format'

export default function OrganizerDashboard() {
  const [search, setSearch] = useState('')
  const [data, setData] = useState({ events: [], counts: {} })
  const [error, setError] = useState('')

  useEffect(() => {
    const params = search.trim() ? `?search=${encodeURIComponent(search.trim())}` : ''
    apiRequest(`/events/mine${params}`)
      .then(setData)
      .catch((requestError) => setError(requestError.message))
  }, [search])

  return (
    <DashboardShell
      eyebrow="Organizer workspace"
      title="Organizer Dashboard"
      description="Monitor your event counts and search your own event catalog."
    >
      {error && <p className="error">{error}</p>}
      <div className="card-grid">
        {['Draft', 'Upcoming', 'Open', 'Closed'].map((state) => (
          <article className={`stat-card ${state.toLowerCase()}`} key={state}>
            <h2>{state}</h2>
            <p>{data.counts[state] || 0}</p>
          </article>
        ))}
      </div>
      <div className="toolbar" style={{ marginTop: 18 }}>
        <div className="search-field">
          <Icon name="search" size={18} />
          <input aria-label="Search event title or code" placeholder="Search event title or code" value={search} onChange={(event) => setSearch(event.target.value)} />
        </div>
      </div>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Code</th><th>Title</th><th>Format</th><th>Fee</th><th>Closing</th><th>State</th></tr></thead>
          <tbody>
            {data.events.map((event) => (
              <tr key={event.code}>
                <td>{event.code}</td>
                <td><Link to={`/events/${event.code}`}>{event.title}</Link></td>
                <td>{event.format}</td>
                <td>{formatFee(event.fee)}</td>
                <td>{formatDateTime(event.closing)}</td>
                <td><span className={`status-badge status-${event.published ? event.state.toLowerCase() : 'draft'}`}>{event.published ? event.state : 'Draft'}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!data.events.length && <div className="empty-state"><Icon name="search" size={28} /><p>No events found.</p></div>}
    </DashboardShell>
  )
}