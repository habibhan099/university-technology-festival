import { useEffect, useState } from 'react'
import DashboardShell from '../components/DashboardShell'
import { apiRequest } from '../services/api'

const emptyScores = { design: 0, execution: 0, impact: 0 }
export default function JudgeDashboard() {
  const [events, setEvents] = useState([])
  const [selected, setSelected] = useState(null)
  const [progress, setProgress] = useState(null)
  const [scores, setScores] = useState({})
  const [error, setError] = useState('')
  const loadEvents = () => apiRequest('/events/judged').then(data => setEvents(data.items || [])).catch(e => setError(e.message))
  useEffect(() => { loadEvents() }, [])
  const open = async (event) => { try { const data = await apiRequest(`/events/${event.code}/judge-progress`); setSelected(event); setProgress(data); const forms = {}; data.eligible.forEach(team => { const saved = data.evaluations.find(e => String(e.entryId) === String(team.entryId)); forms[team.entryId] = saved?.draft || saved?.submitted || emptyScores }); setScores(forms); setError('') } catch (e) { setError(e.message) } }
  const save = async (team, submit) => { try { await apiRequest(`/registrations/events/${progress.eventId}/entries/${team.entryId}/evaluations`, { method: 'POST', body: JSON.stringify({ scores: scores[team.entryId], submit }) }); setError(''); await open(selected) } catch (e) { setError(e.message) } }
  return <DashboardShell eyebrow="Judge workspace" title="Judge Dashboard" description="Review only your assigned competitions, qualified teams, and your own scoring progress.">
    {error && <p className="error">{error}</p>}
    <section className="card-grid">{events.map(event => <article className="panel" key={event.id}><h2>{event.code} — {event.title}</h2><p>Day {event.festivalDay || 'Unscheduled'} · {event.venue?.name || 'Venue pending'} · {event.sessionStart || '—'}–{event.sessionEnd || '—'}</p><p>Attendance {event.attendanceFinalized ? 'final' : 'not final'} · Results {event.resultsPublished ? 'published' : 'unpublished'}</p><button className="button" type="button" onClick={() => open(event)}>Open scoring</button></article>)}</section>
    {progress && <section className="form-panel" style={{ marginTop: 24 }}><h2>{selected.code} · Eligible teams</h2><p>Scores remain private to you until publication. Submit all three criteria as whole values from 0 to 100.</p>{progress.eligible.map(team => <article className="panel" key={team.entryId} style={{ marginBottom: 14 }}><h3>{team.teamName}</h3><p>Captain: {team.captain?.name || 'Recorded captain'} · Roster: {team.roster?.map(m => m.name).join(', ')}</p><div className="toolbar">{['design','execution','impact'].map(key => <label key={key}>{key[0].toUpperCase()+key.slice(1)}<input type="number" min="0" max="100" step="1" value={scores[team.entryId]?.[key] ?? 0} disabled={selected.resultsPublished} onChange={e => setScores(current => ({ ...current, [team.entryId]: { ...current[team.entryId], [key]: Number(e.target.value) } }))} /></label>)}</div><button className="button secondary" type="button" disabled={selected.resultsPublished} onClick={() => save(team,false)}>Save private draft</button> <button className="button" type="button" disabled={selected.resultsPublished||!selected?.attendanceFinalized} onClick={() => save(team,true)}>Submit evaluation</button></article>)}</section>}
  </DashboardShell>
}
