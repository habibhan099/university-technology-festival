import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import Icon from '../components/Icons'
import { useAuth } from '../context/AuthContext'
import { apiRequest } from '../services/api'
import { formatDate, formatDateTime, formatFee } from '../utils/format'

export default function Home() {
  const { user } = useAuth()
  const [festival, setFestival] = useState(null)
  const [summary, setSummary] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    Promise.all([
      apiRequest('/festival'),
      apiRequest('/events/home'),
    ])
      .then(([festivalData, eventData]) => {
        setFestival(festivalData)
        setSummary(eventData)
      })
      .catch((requestError) => setError(requestError.message))
  }, [])

  return (
    <section className="home-page">
      <div className="hero">
        <div className="hero-content">
          <span className="eyebrow">University innovation showcase</span>
          <h1>{festival?.title || 'University Technology Festival'}</h1>
          <p className="hero-description">
            Discover technology workshops and competitions, follow registration deadlines,
            and experience a three-day festival built around ideas, innovation, and collaboration.
          </p>
          <div className="hero-meta">
            {festival && (
              <span><Icon name="calendar" size={16} />{formatDate(festival.firstDate)} – {formatDate(festival.lastDate)}</span>
            )}
            <span><Icon name="clock" size={16} />Pakistan time</span>
          </div>
          <div className="hero-actions">
            <Link className="button" to="/events">Browse Events <Icon name="arrow" size={17} /></Link>
            {!user && <Link className="button secondary" to="/register">Register</Link>}
            {!user && <Link className="button secondary" to="/sign-in">Sign In</Link>}
          </div>
        </div>
        <div className="hero-stat-panel">
          <div className="hero-stat">
            <span>Profile ID</span>
            <strong>{user?.id || 'Guest'}</strong>
          </div>
          <div className="hero-stat">
            <span>Current festival time</span>
            <strong>{festival ? formatDateTime(festival.clock) : 'Loading...'}</strong>
          </div>
          <div className="hero-stat">
            <span>Published events</span>
            <strong>{summary?.totalPublished ?? 0}</strong>
          </div>
        </div>
      </div>
      {error && <p className="error">{error}</p>}
      <div className="section-heading">
        <div>
          <span className="eyebrow">Registration deadlines</span>
          <h2>Next 3 events to close</h2>
          <p>Plan ahead using the stored festival clock.</p>
        </div>
      </div>
      <section className="deadline-list">
        {!summary?.nextEvents?.length && <div className="empty-state"><Icon name="calendar" size={28} /><p>No upcoming deadlines.</p></div>}
        {summary?.nextEvents?.map((event) => (
          <div className="deadline-item" key={event.code}>
            <span className="deadline-code">{event.code.slice(0, 3)}</span>
            <div>
              <strong>{event.title}</strong>
              <p>{formatDateTime(event.closing)} · {formatFee(event.fee)}</p>
            </div>
            <Link aria-label={`View ${event.title}`} to={`/events/${event.code}`}><Icon name="chevron" size={20} /></Link>
          </div>
        ))}
      </section>
    </section>
  )
}