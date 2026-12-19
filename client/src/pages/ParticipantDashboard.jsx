import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import DashboardShell from '../components/DashboardShell'
import Icon from '../components/Icons'
import { apiRequest } from '../services/api'
import { formatDateTime, formatFee } from '../utils/format'

export default function ParticipantDashboard() {
  const [profile, setProfile] = useState(null)
  const [events, setEvents] = useState([])
  const [entries, setEntries] = useState([])
  const [notifications, setNotifications] = useState([])
  const [invitations, setInvitations] = useState([])
  const [teams, setTeams] = useState([])
  const [sentInvitations, setSentInvitations] = useState([])
  const [unreadCount, setUnreadCount] = useState(0)
  const [allowance, setAllowance] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    Promise.all([
      apiRequest('/auth/me'),
      apiRequest('/events/open'),
      apiRequest('/registrations/mine'),
      apiRequest('/registrations/notifications'),
      apiRequest('/registrations/invitations/mine'),
      apiRequest('/registrations/teams/mine'),
    ])
      .then(([profileData, eventData, entryData, notificationData, invitationData, teamData]) => {
        setProfile(profileData)
        setEvents(eventData.items)
        setEntries(entryData.entries)
        setAllowance(entryData.remainingAllowance)
        setNotifications(notificationData.items)
        setInvitations(invitationData.received || [])
        setTeams(teamData.teams)
        setSentInvitations(invitationData.sent || teamData.sent || [])
        setUnreadCount(notificationData.unreadCount || 0)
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
      {allowance !== null && (
        <section className="panel" style={{ marginBottom: 28 }}>
          <h2>Festival allowance</h2>
          <p><strong>{allowance}</strong> of 5 confirmed-entry places remaining.</p>
        </section>
      )}
      <div className="section-heading">
        <div><h2>Registration entries</h2><p>Confirmed, waiting-list and historical entries.</p></div>
      </div>
      {entries.map((entry) => (
        <article className="panel" key={entry._id} style={{ marginBottom: 12 }}>
          <strong>{entry.eventId?.code || entry.eventId}</strong> — {entry.type} — {entry.status}
        </article>
      ))}
      {!entries.length && <div className="empty-state"><Icon name="ticket" size={28} /><p>You have no festival entries yet.</p></div>}
      <div className="section-heading">
        <div><h2>Team invitations</h2><p>Invitations received for competition teams.</p></div>
      </div>
      {invitations.map((invitation) => (
        <article className="panel" key={invitation._id} style={{ marginBottom: 12 }}>
          <strong>{invitation.eventId?.code}</strong> — {invitation.teamId?.name} — {invitation.status}
          {invitation.createdAt && <p>Created: {new Date(invitation.createdAt).toLocaleString()}</p>}
          {invitation.respondedAt && <p>Responded: {new Date(invitation.respondedAt).toLocaleString()}</p>}
          {invitation.status === 'Pending' && (
            <>
              <button className="button" type="button" onClick={async () => {
                await apiRequest(`/registrations/invitations/${invitation._id}/respond`, { method: 'POST', body: JSON.stringify({ accept: true }) })
                setInvitations((current) => current.map((item) => item._id === invitation._id ? { ...item, status: 'Accepted' } : item))
              }}>Accept</button>{' '}
              <button className="button secondary" type="button" onClick={async () => {
                await apiRequest(`/registrations/invitations/${invitation._id}/respond`, { method: 'POST', body: JSON.stringify({ accept: false }) })
                setInvitations((current) => current.map((item) => item._id === invitation._id ? { ...item, status: 'Declined' } : item))
              }}>Decline</button>
            </>
          )}
        </article>
      ))}
      {!invitations.length && <div className="empty-state"><p>No team invitations.</p></div>}
      <div className="section-heading">
        <div><h2>My teams</h2><p>Team rosters and captaincy.</p></div>
      </div>
      {teams.map((team) => (
        <article className="panel" key={team._id} style={{ marginBottom: 12 }}>
          <strong>{team.competitionCode || team.eventId?.code} — {team.name}</strong>
          <p>Captain: {team.captainId?.name} · Status: {team.status}</p>
          <p>Members: {team.memberIds.map((member) => member.name).join(', ')}</p>
          <p>Registration: {team.registrationStatus}</p>
          <p>Outstanding invitations: {(team.outstandingInvitations || []).map((invitation) => invitation.recipientId?.name || invitation.recipientId?.email).join(', ') || 'None'}</p>
        </article>
      ))}
      {!teams.length && <div className="empty-state"><p>No teams.</p></div>}
      <div className="section-heading">
        <div><h2>Sent invitations</h2><p>Invitation outcomes for teams you sent.</p></div>
      </div>
      {sentInvitations.map((invitation) => (
        <article className="panel" key={invitation._id} style={{ marginBottom: 12 }}>
          <strong>{invitation.eventId?.code} — {invitation.teamId?.name}</strong>
          <p>{invitation.recipientId?.name || invitation.recipientId?.email}: {invitation.status}</p>
          {invitation.createdAt && <p>Created: {new Date(invitation.createdAt).toLocaleString()}</p>}
          {invitation.respondedAt && <p>Responded: {new Date(invitation.respondedAt).toLocaleString()}</p>}
        </article>
      ))}
      {!sentInvitations.length && <div className="empty-state"><p>No sent invitations.</p></div>}
      <div className="section-heading">
        <div><h2>Notifications</h2><p>Persistent registration notices. Unread: {unreadCount}</p></div>
      </div>
      {notifications.map((notification) => (
        <article className="panel" key={notification._id} style={{ marginBottom: 12 }}>
          <strong>{notification.action}</strong>: {notification.message}
          {!notification.read && (
            <button className="button secondary" type="button" onClick={async () => {
              await apiRequest(`/registrations/notifications/${notification._id}/read`, { method: 'PUT' })
              setNotifications((current) => current.map((item) => item._id === notification._id ? { ...item, read: true } : item))
              setUnreadCount((count) => Math.max(0, count - 1))
              window.dispatchEvent(new Event('festival-notice-read'))
            }}>Mark read</button>
          )}
        </article>
      ))}
      {!notifications.length && <div className="empty-state"><p>No notifications.</p></div>}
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