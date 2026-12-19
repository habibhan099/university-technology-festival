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
  const [teamName, setTeamName] = useState('')
  const [inviteEmail, setInviteEmail] = useState('')
  const [teamId, setTeamId] = useState('')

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
      const result = event.format === 'Workshop'
        ? await apiRequest(`/registrations/workshops/${code}/register`, { method: 'POST' })
        : await apiRequest(`/registrations/competitions/${code}/teams`, {
            method: 'POST',
            body: JSON.stringify({ name: teamName.trim() || `${user.name}'s team` }),
          })
      if (result.team?._id) setTeamId(result.team._id)
      setEvent((current) => ({
        ...current,
        registered: event.format === 'Workshop' ? true : current.registered,
        paymentStatus: result.entry?.paymentStatus || current.paymentStatus,
      }))
      setRegistrationMessage(result.entry ? 'Registration request submitted.' : 'Team created. Invite members and submit the team entry.')
    } catch (requestError) {
      setRegistrationError(requestError.message)
    } finally {
      setIsRegistering(false)
    }
  }

  const invite = async () => {
    setRegistrationError('')
    setRegistrationMessage('')
    try {
      await apiRequest(`/registrations/teams/${teamId}/invitations`, {
        method: 'POST',
        body: JSON.stringify({ email: inviteEmail }),
      })
      setRegistrationMessage('Invitation sent.')
      setInviteEmail('')
    } catch (requestError) {
      setRegistrationError(requestError.message)
    }
  }

  const submitTeam = async () => {
    setRegistrationError('')
    setRegistrationMessage('')
    try {
      const result = await apiRequest(`/registrations/teams/${teamId}/submit`, { method: 'POST' })
      setRegistrationMessage(result.entry?.status === 'Confirmed' ? 'Team entry confirmed.' : 'Team entered on the waiting list.')
    } catch (requestError) {
      setRegistrationError(requestError.message)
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
        <article className="info-card"><Icon name="users" /><div><h2>Vacancies</h2><p>{event.vacancies ?? event.availableSeats}</p></div></article>
        <article className="info-card"><Icon name="users" /><div><h2>Waiting queue</h2><p>{event.queueSize ?? 0}</p></div></article>
        <article className="info-card"><Icon name="profile" /><div><h2>My status</h2><p>{event.myStatus || 'Not registered'}</p></div></article>
        {event.remainingAllowance !== undefined && <article className="info-card"><Icon name="ticket" /><div><h2>Remaining allowance</h2><p>{event.remainingAllowance} / 5</p></div></article>}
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
        {event.registered && event.format === 'Workshop' ? (
          <p className="success" role="status">
            You are registered. Payment status: {event.paymentStatus === 'Unpaid' ? 'Unpaid (payment due; no online payment collected)' : 'Not required'}.
          </p>
        ) : (
          <>
            {registrationError && <p className="error" role="alert">{registrationError}</p>}
            {registrationMessage && <p className="success" role="status">{registrationMessage}</p>}
            {!isLoading && user?.role === 'Participant' && event.state === 'Open' && event.format === 'Competition' && !teamId && (
              <div>
                <label htmlFor="team-name">Team name</label>
                <input id="team-name" value={teamName} onChange={(change) => setTeamName(change.target.value)} />
                <button className="button" type="button" disabled={isRegistering} onClick={register}>
                  {isRegistering ? 'Creating...' : 'Create team'}
                </button>
              </div>
            )}
            {!isLoading && user?.role === 'Participant' && event.state === 'Open' && event.format === 'Workshop' && (
              <button className="button" type="button" disabled={isRegistering} onClick={register}>
                {isRegistering ? 'Registering...' : 'Request place or join waiting list'}
              </button>
            )}
            {teamId && event.format === 'Competition' && (
              <div>
                <label htmlFor="invite-email">Invite participant by email</label>
                <input id="invite-email" type="email" value={inviteEmail} onChange={(change) => setInviteEmail(change.target.value)} />
                <button className="button secondary" type="button" onClick={invite}>Send invitation</button>
                <button className="button" type="button" onClick={submitTeam}>Submit team entry</button>
              </div>
            )}
            {!isLoading && user?.role === 'Participant' && event.state !== 'Open' && (
              <p className="muted">Registration is available only while this event is open.</p>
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