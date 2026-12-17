import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import DashboardShell from '../components/DashboardShell'
import Icon from '../components/Icons'
import { apiRequest } from '../services/api'
import { formatDateTime, formatFee } from '../utils/format'

export default function ParticipantDashboard() {
  const [profile, setProfile] = useState(null)
  const [events, setEvents] = useState([])
  const [registrations, setRegistrations] = useState([])
  const [error, setError] = useState('')

  useEffect(() => {
    Promise.all([
      apiRequest('/auth/me'),
      apiRequest('/events/open'),
      apiRequest('/events/registrations/mine'),
    ])
      .then(([profileData, eventData, registrationData]) => {
        setProfile(profileData)
        setEvents(eventData.items)
        setRegistrations(registrationData.items)
      })
      .catch((requestError) => setError(requestError.message))
  }, [])

  return (
    <DashboardShell
      eyebrow="Participant workspace"
      title="Participant Dashboard"
      description="Review your personal details and the events currently open for registration."
    >
      {error && <p className="error">{error}</p>}
      {profile && (
        <section className="panel" style={{ marginBottom: 28 }}>
          <h2>Personal details</h2>
          <div className="profile-summary">
            <div><span>Name</span><strong>{profile.name}</strong></div>
            <div><span>Email</span><strong>{profile.email}</strong></div>
            <div><span>University</span><strong>{profile.university}</strong></div>
            <div><span>Academic Division</span><strong>{profile.academicDivision}</strong></div>
          </div>
        </section>
      )}
      <div className="section-heading">
        <div><h2>My registrations</h2><p>Events you have signed up for.</p></div>
      </div>
      <div className="card-grid">
        {registrations.map(({ event, paymentStatus }) => (
          <article className="event-card" key={event.code}>
            <div className="event-card-top">
              <span className="event-code">{event.code}</span>
              <span className="status-badge status-open">Registered</span>
            </div>
            <h2>{event.title}</h2>
            <p className="event-format">{event.format}</p>
            <div className="event-card-details">
              <div><span>Payment status</span><strong>{paymentStatus === 'Unpaid' ? 'Unpaid (due)' : 'Not required'}</strong></div>
              <div><span>Fee</span><strong>{formatFee(event.fee)}</strong></div>
            </div>
            <Link className="button secondary" to={`/events/${event.code}`}>Event Details <Icon name="arrow" size={16} /></Link>
          </article>
        ))}
      </div>
      {!registrations.length && <div className="empty-state"><Icon name="ticket" size={28} /><p>You have no event registrations yet.</p></div>}
      <div className="section-heading">
        <div><h2>Open events</h2><p>Events with registration currently open.</p></div>
      </div>
      <div className="card-grid">
        {events.map((event) => (
          <article className="event-card" key={event.code}>
            <div className="event-card-top">
              <span className="event-code">{event.code}</span>
              <span className="status-badge status-open">Open</span>
            </div>
            <h2>{event.title}</h2>
            <p className="event-format">{event.format}</p>
            <div className="event-card-details">
              <div><span>Fee</span><strong>{formatFee(event.fee)}</strong></div>
              <div><span>Closes</span><strong>{formatDateTime(event.closing)}</strong></div>
            </div>
            <Link className="button secondary" to={`/events/${event.code}`}>Event Details <Icon name="arrow" size={16} /></Link>
          </article>
        ))}
      </div>
      {!events.length && <div className="empty-state"><Icon name="ticket" size={28} /><p>No open events.</p></div>}
    </DashboardShell>
  )
}