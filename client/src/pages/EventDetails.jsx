import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import Icon from '../components/Icons'
import { useAuth } from '../context/AuthContext'
import { apiRequest } from '../services/api'
import { formatDateTime, formatFee } from '../utils/format'

const formatScore = (value) => {
  const text = String(Number(value))
  const [whole = '0', fraction = ''] = text.split('.')
  let cents = Number(whole) * 100 + Number((fraction + '00').slice(0, 2))
  if (Number(fraction[2] || 0) >= 5) cents += 1
  return (cents / 100).toFixed(2)
}

export default function EventDetails() {
  const { code } = useParams()
  const { user, isLoading } = useAuth()
  const userId = user?.id
  const userRole = user?.role
  const [event, setEvent] = useState(null)
  const [error, setError] = useState('')
  const [registrationError, setRegistrationError] = useState('')
  const [registrationMessage, setRegistrationMessage] = useState('')
  const [isRegistering, setIsRegistering] = useState(false)
  const [teamName, setTeamName] = useState('')
  const [inviteEmail, setInviteEmail] = useState('')
  const [teamId, setTeamId] = useState('')
  const [results, setResults] = useState(null)
  const [resultVersion, setResultVersion] = useState('current')
  const [appealForm, setAppealForm] = useState({ entryId: '', criterion: 'Design', grounds: '' })

  useEffect(() => {
    apiRequest(`/events/${code}`).then(setEvent).catch((requestError) => setError(requestError.message))
    apiRequest(`/events/${code}/results`).then(setResults).catch(() => setResults(null))
  }, [code])

  // Restore an unfinished team after a page refresh so its captain can still
  // invite members and submit the entry instead of being stranded mid-flow.
  useEffect(() => {
    if (!userId || userRole !== 'Participant') return
    apiRequest('/registrations/teams/mine').then((data) => {
      const unfinished = (data.teams || []).find((team) =>
        team.eventId?.code === code &&
        String(team.captainId?._id || team.captainId) === String(userId) &&
        team.status === 'Open' &&
        team.registrationStatus === 'Not submitted'
      )
      if (unfinished) setTeamId(unfinished._id)
    }).catch(() => {})
  }, [code, userId, userRole])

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

  const submitAppeal = async () => { try { await apiRequest(`/events/${code}/appeals`, { method: 'POST', body: JSON.stringify(appealForm) }); setRegistrationMessage('Appeal submitted for administrator review.'); setRegistrationError('') } catch (e) { setRegistrationError(e.message) } }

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
      {event.cancelledAt && (
        <section className="panel description-panel" aria-label="Public cancellation record">
          <h2>Cancellation record</h2>
          <p><strong>Cancelled:</strong> {formatDateTime(event.cancelledAt)}</p>
          <p><strong>Reason:</strong> {event.cancellationReason || 'No reason was recorded.'}</p>
        </section>
      )}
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
        <article className="info-card"><Icon name="clock" /><div><h2>Festival session</h2><p>{event.cancelledAt ? 'Cancelled — no active session' : event.festivalDay ? `Day ${event.festivalDay} · ${event.venue || 'Venue'} · ${event.sessionStart}–${event.sessionEnd}` : 'Unscheduled — awaiting allocation'}</p></div></article>
        <article className="info-card"><Icon name="spark" /><div><h2>Registration state</h2><p>{event.state}</p></div></article>
      </div>
      <section className="panel description-panel">
        <h2>Description</h2>
        <p>{event.description}</p>
      </section>
      {event.format === 'Competition' && results?.versions?.length > 0 && <section className="panel description-panel"><h2>Published results</h2><label>Publication version<select value={resultVersion} onChange={e => setResultVersion(e.target.value)}><option value="current">Latest publication</option>{results.versions.map(v => <option key={v.version} value={v.version}>Version {v.version}</option>)}</select></label>{(resultVersion === 'current' ? results.current : results.versions.find(v => String(v.version) === resultVersion)?.ranking)?.map(row => <article className="panel" key={row.entryId}><strong>Rank {row.rank} · {row.team || 'Team'}</strong><p>Design {formatScore(row.design)} · Execution {formatScore(row.execution)} · Impact {formatScore(row.impact)} · Total {formatScore(row.total)}</p></article>)}{(results.qualification || results.myQualification)?.excluded?.map(team => <article className="panel" key={team.entryId}><strong>{team.teamName} — Excluded</strong><p>{team.reason} · Present {team.presentCount}/{team.requiredHeadcount} required</p></article>)}{user?.role === 'Participant' && <div className="stack"><h3>Challenge one criterion</h3><label>Entry ID<input value={appealForm.entryId} onChange={e => setAppealForm({ ...appealForm, entryId: e.target.value })} /></label><label>Criterion<select value={appealForm.criterion} onChange={e => setAppealForm({ ...appealForm, criterion: e.target.value })}><option>Design</option><option>Execution</option><option>Impact</option></select></label><label>Written grounds<textarea value={appealForm.grounds} onChange={e => setAppealForm({ ...appealForm, grounds: e.target.value })} /></label><button className="button" type="button" onClick={submitAppeal}>Submit appeal</button></div>}</section>}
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
            {event.cancelledAt && <p className="error">This event was cancelled. Its public cancellation record remains available.</p>}
            {!isLoading && user?.role === 'Participant' && event.state === 'Open' && !event.cancelledAt && event.format === 'Competition' && !teamId && (
              <div>
                <label htmlFor="team-name">Team name</label>
                <input id="team-name" value={teamName} onChange={(change) => setTeamName(change.target.value)} />
                <button className="button" type="button" disabled={isRegistering} onClick={register}>
                  {isRegistering ? 'Creating...' : 'Create team'}
                </button>
              </div>
            )}
            {event.cancelledAt && <p className="error">This event was cancelled. Its public cancellation record remains available.</p>}
            {!isLoading && user?.role === 'Participant' && event.state === 'Open' && !event.cancelledAt && event.format === 'Workshop' && (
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