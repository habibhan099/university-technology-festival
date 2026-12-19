import { useEffect, useState } from 'react'
import DashboardShell from '../components/DashboardShell'
import { apiRequest } from '../services/api'
import { toInputDateTime } from '../utils/format'

export default function AdminDashboard() {
  const [festival, setFestival] = useState(null)
  const [festivalForm, setFestivalForm] = useState({ title: '', firstDate: '', clock: '' })
  const [accountTotals, setAccountTotals] = useState({})
  const [eventTotals, setEventTotals] = useState({ Draft: 0, Upcoming: 0, Open: 0, Closed: 0, Cancelled: 0 })
  const [userForm, setUserForm] = useState({ name: '', email: '', password: '', role: 'Organizer' })
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [venueForm, setVenueForm] = useState({ code: '', name: '', seats: 1 })
  const [venues, setVenues] = useState([])
  const [report, setReport] = useState(null)
  const [events, setEvents] = useState([])
  const [pendingPayments, setPendingPayments] = useState([])
  const [pendingAppeals, setPendingAppeals] = useState([])
  const [refundForm, setRefundForm] = useState({ entryId: '', amount: 1, transactionId: '' })
  const [reportFilters, setReportFilters] = useState({ organizerId: '', eventCode: '' })
  const [auditFilter, setAuditFilter] = useState({ eventCode: '', action: '' })
  const [auditItems, setAuditItems] = useState([])
  const [statementLookup, setStatementLookup] = useState({ entryId: '', reference: '' })
  const [adminStatement, setAdminStatement] = useState(null)

  const load = () => {
    Promise.all([
      apiRequest('/festival'),
      apiRequest('/users/totals'),
      apiRequest('/events/all'),
      apiRequest('/festival/venues'),
      apiRequest('/registrations/payments/pending'),
      apiRequest('/registrations/appeals/pending'),
    ])
      .then(([festivalData, totalsData, eventData, venueData, paymentData, appealData]) => {
        setFestival(festivalData)
        setFestivalForm({
          title: festivalData.title,
          firstDate: festivalData.firstDate,
          clock: toInputDateTime(festivalData.clock),
        })
        setAccountTotals(totalsData)
        setEventTotals(eventData.counts)
        setEvents(eventData.events || [])
        setVenues(venueData.items || [])
        setPendingPayments(paymentData.items || [])
        setPendingAppeals(appealData.items || [])
      })
      .catch((requestError) => setError(requestError.message))
  }

  useEffect(load, [])

  const saveConfig = async (event) => {
    event.preventDefault()
    setError('')
    setMessage('')
    try {
      await apiRequest('/festival/config', {
        method: 'PUT',
        body: JSON.stringify(festivalForm),
      })
      setMessage('Festival configuration saved.')
      load()
    } catch (requestError) {
      setError(requestError.message)
    }
  }

  const advanceClock = async (event) => {
    event.preventDefault()
    setError('')
    setMessage('')
    try {
      await apiRequest('/festival/clock', {
        method: 'PUT',
        body: JSON.stringify({ clock: festivalForm.clock }),
      })
      setMessage('Clock advanced.')
      load()
    } catch (requestError) {
      setError(requestError.message)
    }
  }

  const editVenue = async (venue) => { const name = window.prompt('Venue name', venue.name); if (!name) return; const seats = Number(window.prompt('Venue seat count', String(venue.seats))); if (!Number.isInteger(seats) || seats < 1) return; try { await apiRequest(`/festival/venues/${venue._id}`, { method: 'PUT', body: JSON.stringify({ name, seats }) }); setMessage('Venue updated.'); load() } catch (e) { setError(e.message) } }
  const createVenue = async (event) => { event.preventDefault(); setError(''); try { await apiRequest('/festival/venues', { method: 'POST', body: JSON.stringify(venueForm) }); setVenueForm({ code: '', name: '', seats: 1 }); setMessage('Venue created.'); load() } catch (requestError) { setError(requestError.message) } }
  const decideAppeal = async (appeal, decision) => { const reasons = window.prompt('Administrator ruling reasons'); if (!reasons) return; const certifiedScore = decision === 'Accept' ? Number(window.prompt('Certified replacement criterion average (0-100)')) : undefined; if (decision === 'Accept' && (!Number.isInteger(certifiedScore) || certifiedScore < 0 || certifiedScore > 100)) return; try { const currentResults = await apiRequest(`/events/${appeal.eventId.code}/results`); const reviewedCurrentVersion = currentResults?.current?.version || currentResults?.versions?.at(-1)?.version; await apiRequest(`/registrations/appeals/${appeal._id}/decision`, { method: 'POST', body: JSON.stringify({ decision, reasons, certifiedScore, reviewedCurrentVersion }) }); setMessage(`Appeal ${decision.toLowerCase()}ed.`); load() } catch (e) { setError(e.message) } }
  const payRefund = async (event) => { event.preventDefault(); try { await apiRequest(`/registrations/entries/${refundForm.entryId}/refunds`, { method: 'POST', body: JSON.stringify(refundForm) }); setMessage('Refund installment recorded.'); setRefundForm({ entryId: '', amount: 1, transactionId: '' }); load() } catch (e) { setError(e.message) } }
  const decidePayment = async (paymentId, decision) => { const reason = decision === 'Reject' ? window.prompt('Reason for rejection') : ''; if (decision === 'Reject' && !reason) return; try { await apiRequest(`/registrations/payments/${paymentId}/decision`, { method: 'POST', body: JSON.stringify({ decision, reason }) }); setMessage(`Payment ${decision.toLowerCase()}ed.`); load() } catch (e) { setError(e.message) } }
  const loadReport = async () => { try { const params = new URLSearchParams(); if (reportFilters.organizerId) params.set('organizerId', reportFilters.organizerId); if (reportFilters.eventCode) params.set('eventCode', reportFilters.eventCode); setReport(await apiRequest(`/festival/reports?${params}`)); setError('') } catch (requestError) { setError(requestError.message) } }
  const loadAdminStatement = async () => { try { const params = new URLSearchParams(); if (statementLookup.entryId) params.set('entryId', statementLookup.entryId); if (statementLookup.reference) params.set('reference', statementLookup.reference); setAdminStatement(await apiRequest(`/registrations/admin-statement?${params}`)); setError('') } catch (e) { setError(e.message) } }
  const loadAudit = async () => { try { const params = new URLSearchParams(); if (auditFilter.eventCode) params.set('eventCode', auditFilter.eventCode); if (auditFilter.action) params.set('action', auditFilter.action); const data = await apiRequest(`/festival/audit?${params}`); setAuditItems(data.items || []); setError('') } catch (e) { setError(e.message) } }
  const cancelEvent = async (code) => { const reason = window.prompt(`Cancellation reason for ${code}`); if (!reason) return; try { await apiRequest(`/events/${code}/cancel`, { method: 'POST', body: JSON.stringify({ reason }) }); setMessage(`${code} cancelled.`); load() } catch (requestError) { setError(requestError.message) } }

  const createUser = async (event) => {
    event.preventDefault()
    setError('')
    setMessage('')
    try {
      await apiRequest('/users', {
        method: 'POST',
        body: JSON.stringify(userForm),
      })
      setUserForm({ name: '', email: '', password: '', role: 'Organizer' })
      setMessage('User created.')
      load()
    } catch (requestError) {
      setError(requestError.message)
    }
  }

  return (
    <DashboardShell
      eyebrow="Admin workspace"
      title="Admin Dashboard"
      description="Configure the festival, control the stored clock, and manage account totals."
    >
      {error && <p className="error">{error}</p>}
      {message && <p className="success">{message}</p>}
      <div className="card-grid">
        {['Participant', 'Organizer', 'Judge', 'Admin'].map((role) => (
          <article className="stat-card" key={role}><h2>{role}</h2><p>{accountTotals[role] || 0}</p></article>
        ))}
        {['Draft', 'Upcoming', 'Open', 'Closed', 'Cancelled'].map((state) => (
          <article className={`stat-card ${state.toLowerCase()}`} key={state}><h2>{state} events</h2><p>{eventTotals[state] || 0}</p></article>
        ))}
      </div>
      <section className="form-panel" style={{ marginTop: 22 }}>
        <h2>Festival configuration</h2>
        <form className="stack" onSubmit={saveConfig}>
          <label>Festival title<input required value={festivalForm.title} onChange={(event) => setFestivalForm({ ...festivalForm, title: event.target.value })} /></label>
          <label>First date<input required disabled={festival?.datesLocked} type="date" value={festivalForm.firstDate} onChange={(event) => setFestivalForm({ ...festivalForm, firstDate: event.target.value })} /></label>
          <label>Initial clock<input required type="datetime-local" value={festivalForm.clock} onChange={(event) => setFestivalForm({ ...festivalForm, clock: event.target.value })} /></label>
          <button className="button" type="submit">Save</button>
        </form>
      </section>
      <section className="form-panel" style={{ marginTop: 22 }}>
        <h2>Festival clock</h2>
        <form className="stack" onSubmit={advanceClock}>
          <label>Clock<input required type="datetime-local" value={festivalForm.clock} onChange={(event) => setFestivalForm({ ...festivalForm, clock: event.target.value })} /></label>
          <button className="button" type="submit">Advance Clock</button>
        </form>
      </section>
      <section className="form-panel" style={{ marginTop: 22 }}>
        <h2>Venue management</h2>
        <form className="stack" onSubmit={createVenue}>
          <label>Venue code<input required value={venueForm.code} onChange={(e) => setVenueForm({ ...venueForm, code: e.target.value })} /></label>
          <label>Venue name<input required value={venueForm.name} onChange={(e) => setVenueForm({ ...venueForm, name: e.target.value })} /></label>
          <label>Seats<input required type="number" min="1" value={venueForm.seats} onChange={(e) => setVenueForm({ ...venueForm, seats: Number(e.target.value) })} /></label>
          <button className="button" type="submit">Add Venue</button>
        </form>
        <div className="table-wrap"><table><thead><tr><th>Code</th><th>Name</th><th>Seats</th><th>Actions</th></tr></thead><tbody>{venues.map(v => <tr key={v._id}><td>{v.code}</td><td>{v.name}</td><td>{v.seats}</td><td><button className="button secondary" type="button" onClick={() => editVenue(v)}>Edit capacity / name</button></td></tr>)}</tbody></table></div>
      </section>
      <section className="form-panel" style={{ marginTop: 22 }}><h2>Appeals awaiting ruling</h2>{pendingAppeals.map(a => <article className="panel" key={a._id}><strong>{a.eventId?.code} · {a.criterion} appeal · ranking v{a.rankingVersion}</strong><p>{a.grounds}</p><p>Entry {a.entryId?._id} · Captain {a.captainId}</p><button className="button" type="button" onClick={() => decideAppeal(a, 'Accept')}>Accept</button> <button className="button danger" type="button" onClick={() => decideAppeal(a, 'Reject')}>Reject</button></article>)}{!pendingAppeals.length && <p>No pending appeals.</p>}</section>
      <section className="form-panel" style={{ marginTop: 22 }}><h2>Payment verification queue</h2>{pendingPayments.map(p => <article className="panel" key={p._id}><strong>{p.entryId?.eventId?.code} · {p.entryId?._id}</strong><p>Ref {p.reference} · PKR {p.amount} · submitted by {p.submittedBy?.name}</p><button className="button" type="button" onClick={() => decidePayment(p._id, 'Verify')}>Verify</button> <button className="button danger" type="button" onClick={() => decidePayment(p._id, 'Reject')}>Reject</button></article>)}{!pendingPayments.length && <p>No pending payment submissions.</p>}</section>
      <section className="form-panel" style={{ marginTop: 22 }}><h2>Financial report</h2><div className="toolbar"><label>Organizer ID<input value={reportFilters.organizerId} onChange={e => setReportFilters({ ...reportFilters, organizerId: e.target.value })} /></label><label>Event code<input value={reportFilters.eventCode} onChange={e => setReportFilters({ ...reportFilters, eventCode: e.target.value })} /></label></div><button className="button secondary" type="button" onClick={loadReport}>Run filtered report</button>{report && <div className="card-grid"><article className="stat-card"><h3>Verified receipts</h3><p>PKR {report.verifiedReceipts}</p></article><article className="stat-card"><h3>Refunds paid</h3><p>PKR {report.refundsPaid}</p></article><article className="stat-card"><h3>Refunds outstanding</h3><p>PKR {report.refundsOutstanding}</p></article><article className="stat-card"><h3>Net retained</h3><p>PKR {report.netCashRetained}</p></article></div>}</section>
      <section className="form-panel" style={{ marginTop: 22 }}><h2>Refund installment</h2><form className="stack" onSubmit={payRefund}><label>Entry ID<input required value={refundForm.entryId} onChange={e => setRefundForm({ ...refundForm, entryId: e.target.value })} /></label><label>Amount PKR<input required type="number" min="1" value={refundForm.amount} onChange={e => setRefundForm({ ...refundForm, amount: Number(e.target.value) })} /></label><label>Transaction ID<input required value={refundForm.transactionId} onChange={e => setRefundForm({ ...refundForm, transactionId: e.target.value })} /></label><button className="button" type="submit">Record refund installment</button></form></section>
      <section className="form-panel" style={{ marginTop: 22 }}><h2>Financial history lookup</h2><div className="toolbar"><label>Entry ID<input value={statementLookup.entryId} onChange={e => setStatementLookup({ ...statementLookup, entryId: e.target.value, reference: '' })} /></label><label>Payment reference<input value={statementLookup.reference} onChange={e => setStatementLookup({ ...statementLookup, reference: e.target.value, entryId: '' })} /></label></div><button className="button secondary" type="button" onClick={loadAdminStatement}>Retrieve statement</button>{adminStatement && <pre>{JSON.stringify(adminStatement, null, 2)}</pre>}</section>
      <section className="form-panel" style={{ marginTop: 22 }}><h2>Audit trail</h2><div className="toolbar"><label>Event code<input value={auditFilter.eventCode} onChange={e => setAuditFilter({ ...auditFilter, eventCode: e.target.value })} /></label><label>Action<input value={auditFilter.action} onChange={e => setAuditFilter({ ...auditFilter, action: e.target.value })} /></label></div><button className="button secondary" type="button" onClick={loadAudit}>Search audit</button>{auditItems.map(item => <article className="panel" key={item._id}><strong>{item.action} · {item.actorName} ({item.actorRole})</strong><p>Festival time {new Date(item.festivalTime).toLocaleString()} · Event {item.eventId || '—'} · Entry {item.entryId || '—'}</p><pre>{JSON.stringify({ before: item.before, after: item.after, details: item.details }, null, 2)}</pre></article>)}</section>
      <section className="form-panel" style={{ marginTop: 22 }}><h2>Published events</h2>{events.filter(e => e.published && !e.cancelledAt).map(e => <article className="panel" key={e.code}><strong>{e.code} — {e.title}</strong><p>{e.format} · {e.state}</p><button className="button danger" type="button" onClick={() => cancelEvent(e.code)}>Cancel event</button></article>)}</section>
      <section className="form-panel" style={{ marginTop: 22 }}><h2>Public cancellation records</h2>{events.filter(e => e.published && e.cancelledAt).map(e => <article className="panel" key={e.code}><strong>{e.code} — {e.title}</strong><p>Cancelled {new Date(e.cancelledAt).toLocaleString()} · {e.cancellationReason}</p></article>)}{!events.some(e => e.published && e.cancelledAt) && <p>No cancelled events.</p>}</section>
      <section className="form-panel" style={{ marginTop: 22 }}>
        <h2>Create User</h2>
        <form className="stack" onSubmit={createUser}>
          <label>Name<input required value={userForm.name} onChange={(event) => setUserForm({ ...userForm, name: event.target.value })} /></label>
          <label>Email<input required type="email" value={userForm.email} onChange={(event) => setUserForm({ ...userForm, email: event.target.value })} /></label>
          <label>Password<input required type="password" value={userForm.password} onChange={(event) => setUserForm({ ...userForm, password: event.target.value })} /></label>
          <label>Role<select value={userForm.role} onChange={(event) => setUserForm({ ...userForm, role: event.target.value })}><option>Organizer</option><option>Judge</option></select></label>
          <button className="button" type="submit">Create User</button>
        </form>
      </section>
    </DashboardShell>
  )
}