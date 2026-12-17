import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import Icon from '../components/Icons'
import { useAuth } from '../context/AuthContext'
import { apiRequest } from '../services/api'
import { formatDateTime, formatFee } from '../utils/format'

export default function EventDetails() {
  const { code } = useParams()
  const { user, isLoading } = useAuth()
  const [event, setEvent] = useState(null)
  const [error, setError] = useState('')
  const [registrationError, setRegistrationError] = useState('')
  const [registrationMessage, setRegistrationMessage] = useState('')
  const [isRegistering, setIsRegistering] = useState(false)

  useEffect(() => {
    apiRequest(`/events/${code}`)
      .then(setEvent)
      .catch((requestError) => setError(requestError.message))
  }, [code])

  const register = async () => {
    setRegistrationError('')
    setRegistrationMessage('')
    setIsRegistering(true)
    try {
      const result = await apiRequest(`/events/${code}/register`, { method: 'POST' })
      setEvent((current) => ({
        ...current,
        ...result.event,
        registered: true,
        paymentStatus: result.paymentStatus,
      }))
      setRegistrationMessage(result.message)
    } catch (requestError) {
      setRegistrationError(requestError.message)
    } finally {
      setIsRegistering(false)
    }
  }

  if (error) return <p className="error">{error}</p>
  if (!event) return <p>Loading...</p>

  return (
    <section>
      <div className="detail-hero">
        <div>
          <span className="detail-code">{event.code}</span>
          <h1>{event.title}</h1>
          <p>{event.format} · Organized by {event.organizerName}</p>
        </div>
        <span className="detail-status">{event.state}</span>
      </div>
      <div className="detail-grid">
        <article className="info-card"><Icon name="ticket" /><div><h2>Format</h2><p>{event.format}</p></div></article>
        <article className="info-card"><Icon name="users" /><div><h2>Capacity</h2><p>{event.capacity}</p></div></article>
        <article className="info-card"><Icon name="users" /><div><h2>Seats available</h2><p>{event.availableSeats}</p></div></article>
        <article className="info-card"><Icon name="ticket" /><div><h2>Fee</h2><p>{formatFee(event.fee)}</p></div></article>
        <article className="info-card"><Icon name="clock" /><div><h2>Registration opening</h2><p>{formatDateTime(event.opening)}</p></div></article>
        <article className="info-card"><Icon name="clock" /><div><h2>Registration closing</h2><p>{formatDateTime(event.closing)}</p></div></article>
        <article className="info-card"><Icon name="profile" /><div><h2>Organizer</h2><p>{event.organizerName}</p></div></article>
        <article className="info-card"><Icon name="spark" /><div><h2>Registration state</h2><p>{event.state}</p></div></article>
      </div>
      <section className="panel description-panel">
        <h2>Description</h2>
        <p>{event.description}</p>
      </section>
      <section className="panel description-panel">
        <h2>Registration</h2>
        {event.registered ? (
          <p className="success" role="status">
            You are registered. Payment status: {event.paymentStatus === 'Unpaid' ? 'Unpaid (payment due; no online payment collected)' : 'Not required'}.
          </p>
        ) : (
          <>
            {registrationError && <p className="error" role="alert">{registrationError}</p>}
            {registrationMessage && <p className="success" role="status">{registrationMessage}</p>}
            {!isLoading && user?.role === 'Participant' && event.state === 'Open' && event.availableSeats > 0 && (
              <button className="button" type="button" disabled={isRegistering} onClick={register}>
                {isRegistering ? 'Registering...' : 'Register for event'}
              </button>
            )}
            {!isLoading && user?.role === 'Participant' && event.state !== 'Open' && (
              <p className="muted">Registration is available only while this event is open.</p>
            )}
            {!isLoading && user?.role === 'Participant' && event.state === 'Open' && event.availableSeats <= 0 && (
              <p className="error">This event has reached its capacity.</p>
            )}
            {!isLoading && !user && (
              <p><Link to="/sign-in">Sign in as a participant</Link> to register.</p>
            )}
            {!isLoading && user && user.role !== 'Participant' && (
              <p className="muted">Only signed-in participants can register.</p>
            )}
          </>
        )}
      </section>
    </section>
  )
}