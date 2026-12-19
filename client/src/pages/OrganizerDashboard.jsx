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
  const [inspection, setInspection] = useState(null)
  const [reason, setReason] = useState({})
  const [allocation, setAllocation] = useState(null)
  const [venues, setVenues] = useState([])
  const [judgeEvent, setJudgeEvent] = useState(null)
  const [judges, setJudges] = useState([])
  const [judgeIds, setJudgeIds] = useState(['', '', ''])
  const [attendance, setAttendance] = useState(null)
  const [allocationForm, setAllocationForm] = useState({ venueId: '', festivalDay: 1, sessionStart: '09:00', sessionEnd: '10:00', version: 0 })

  useEffect(() => {
    const params = search.trim() ? `?search=${encodeURIComponent(search.trim())}` : ''
    apiRequest(`/events/mine${params}`)
      .then(setData)
      .catch((requestError) => setError(requestError.message))
  }, [search])

  const openAllocation = async (code) => { try { const [current, venueData] = await Promise.all([apiRequest(`/events/${code}/allocation`), apiRequest('/festival/venues')]); setAllocation(code); setVenues(venueData.items || []); setAllocationForm({ venueId: current.venue?._id || current.venueId || venueData.items?.[0]?._id || '', festivalDay: current.festivalDay || 1, sessionStart: current.sessionStart || '09:00', sessionEnd: current.sessionEnd || '10:00', version: current.version || 0 }); setError('') } catch (e) { setError(e.message) } }
  const openJudges = async (code) => { try { const data = await apiRequest('/users/judges'); setJudges(data.items || []); setJudgeEvent(code); setJudgeIds(['','','']); setError('') } catch (e) { setError(e.message) } }
  const publishResults = async (code) => { try { await apiRequest(`/events/${code}/results/publish`, { method: 'POST' }); setError(''); setData(await apiRequest('/events/mine')) } catch (e) { setError(e.message) } }
  const openAttendance = async (code, eventId) => { try { const data = await apiRequest(`/events/${code}/attendance/open`, { method: 'POST' }); setAttendance(data); setError('') } catch (e) { try { setAttendance(await apiRequest(`/registrations/events/${eventId}/attendance`)); setError('') } catch { setError(e.message) } } }
  const setAttendanceDecision = async (item, decision) => { try { const data = await apiRequest(`/registrations/attendance/${attendance._id}/member`, { method: 'PUT', body: JSON.stringify({ userId: item.userId, decision }) }); setAttendance(data); setError('') } catch (e) { setError(e.message) } }
  const finalizeAttendance = async () => { try { setAttendance(await apiRequest(`/registrations/attendance/${attendance._id}/finalize`, { method: 'POST' })); setError('') } catch (e) { setError(e.message) } }
  const saveJudges = async (event) => { event.preventDefault(); try { await apiRequest(`/events/${judgeEvent}/judges`, { method: 'POST', body: JSON.stringify({ judgeIds }) }); setJudgeEvent(null); setError('') } catch (e) { setError(e.message) } }
  const saveAllocation = async (event) => { event.preventDefault(); try { await apiRequest(`/events/${allocation}/allocation`, { method: 'PUT', body: JSON.stringify(allocationForm) }); setError(''); setAllocation(null); setData(await apiRequest('/events/mine')); } catch (e) { setError(e.message) } }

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
          <thead><tr><th>Code</th><th>Title</th><th>Format</th><th>Fee</th><th>Closing</th><th>State</th><th>Actions</th></tr></thead>
          <tbody>
            {data.events.map((event) => (
              <tr key={event.code}>
                <td>{event.code}</td>
                <td><Link to={`/events/${event.code}`}>{event.title}</Link></td>
                <td>{event.format}</td>
                <td>{formatFee(event.fee)}</td>
                <td>{formatDateTime(event.closing)}</td>
                <td><span className={`status-badge status-${event.published ? event.state.toLowerCase() : 'draft'}`}>{event.published ? event.state : 'Draft'}</span></td>
                <td><button className="button secondary" type="button" onClick={async () => {
                  try {
                    setInspection(await apiRequest(`/registrations/events/${event.code}/registrations`))
                    setError('')
                  } catch (requestError) { setError(requestError.message) }
                }}>Inspect</button> <button className="button secondary" type="button" onClick={() => openAllocation(event.code)}>Allocate / Move</button> {event.format === 'Competition' && <button className="button secondary" type="button" onClick={() => openJudges(event.code)}>Assign judges</button>} <button className="button secondary" type="button" onClick={() => openAttendance(event.code, event.id)}>Open attendance</button> {event.format === 'Competition' && <button className="button secondary" type="button" onClick={() => publishResults(event.code)}>Publish results</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {attendance && <section className="form-panel" style={{ marginTop: 18 }}><h2>Attendance roster</h2><p>Fixed roster for event {attendance.eventId}. Finalized attendance cannot be changed.</p>{attendance.snapshot.map(item => <article className="panel" key={`${item.entryId}-${item.userId}`}><strong>{item.name}</strong><p>Current decision: {item.decision || 'Pending'}</p><button className="button secondary" type="button" disabled={Boolean(attendance.finalizedAt)} onClick={() => setAttendanceDecision(item, 'Present')}>Present</button> <button className="button secondary" type="button" disabled={Boolean(attendance.finalizedAt)} onClick={() => setAttendanceDecision(item, 'Absent')}>Absent</button></article>)}<button className="button" type="button" disabled={Boolean(attendance.finalizedAt)||attendance.snapshot.some(x=>!x.decision)} onClick={finalizeAttendance}>Finalize attendance</button></section>}
      {judgeEvent && <section className="form-panel" style={{ marginTop: 18 }}><h2>Assign three judges to {judgeEvent}</h2><form className="stack" onSubmit={saveJudges}>{judgeIds.map((id,i) => <label key={i}>Judge {i+1}<select required value={id} onChange={e => setJudgeIds(current => current.map((v,j) => j===i?e.target.value:v))}><option value="">Select judge</option>{judges.filter(j => !judgeIds.includes(j._id) || j._id===id).map(j => <option key={j._id} value={j._id}>{j.name} · {j.email}</option>)}</select></label>)}<button className="button" type="submit">Save judges</button><button className="button secondary" type="button" onClick={() => setJudgeEvent(null)}>Close</button></form></section>}
      {allocation && <section className="form-panel" style={{ marginTop: 18 }}><h2>Allocate or move {allocation}</h2><p>Moves use the schedule version loaded here. A stale version is rejected, and conflicts return affected event codes without exposing private rosters.</p><form className="stack" onSubmit={saveAllocation}><label>Venue<select required value={allocationForm.venueId} onChange={e => setAllocationForm({ ...allocationForm, venueId: e.target.value })}>{venues.map(v => <option key={v._id} value={v._id}>{v.code} — {v.name} ({v.seats} seats)</option>)}</select></label><label>Festival day<select value={allocationForm.festivalDay} onChange={e => setAllocationForm({ ...allocationForm, festivalDay: Number(e.target.value) })}><option value="1">Day 1</option><option value="2">Day 2</option><option value="3">Day 3</option></select></label><label>Start time<input required type="time" step="1800" value={allocationForm.sessionStart} onChange={e => setAllocationForm({ ...allocationForm, sessionStart: e.target.value })} /></label><label>End time<input required type="time" step="1800" value={allocationForm.sessionEnd} onChange={e => setAllocationForm({ ...allocationForm, sessionEnd: e.target.value })} /></label><button className="button" type="submit">Save allocation</button><button className="button secondary" type="button" onClick={() => setAllocation(null)}>Close</button></form></section>}
      {!data.events.length && <div className="empty-state"><Icon name="search" size={28} /><p>No events found.</p></div>}
      {inspection && (
        <section className="panel" style={{ marginTop: 18 }}>
          <h2>{inspection.event.code} registrations</h2>
          <p>Capacity {inspection.event.capacity} · Occupancy {inspection.event.occupied} · Vacancies {inspection.event.vacancies} · Queue {inspection.event.queueSize}</p>
          {inspection.entries.map((entry) => (
            <article className="panel" key={entry._id} style={{ marginBottom: 10 }}>
              <strong>{entry.type} — {entry.status}</strong>
              <p>{entry.roster?.length ? entry.roster.map((member) => member.name || member.email || member).join(', ') : entry.participantId?.name}</p>
              {['Confirmed', 'Waiting'].includes(entry.status) && (
                <div>
                  <input aria-label={`Withdrawal reason for ${entry._id}`} placeholder="Mandatory reason" value={reason[entry._id] || ''} onChange={(change) => setReason((current) => ({ ...current, [entry._id]: change.target.value }))} />
                  <button className="button" type="button" onClick={async () => {
                    try {
                      await apiRequest(`/registrations/entries/${entry._id}/withdraw`, { method: 'POST', body: JSON.stringify({ reason: reason[entry._id] || '' }) })
                      setInspection(await apiRequest(`/registrations/events/${inspection.event.code}/registrations`))
                    } catch (requestError) { setError(requestError.message) }
                  }}>Withdraw</button>
                </div>
              )}
            </article>
          ))}
        </section>
      )}
    </DashboardShell>
  )
}