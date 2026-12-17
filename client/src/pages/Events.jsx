import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import Icon from '../components/Icons'
import { apiRequest } from '../services/api'
import { formatDateTime, formatFee } from '../utils/format'

const defaultFilters = {
  search: '',
  format: '',
  state: '',
  sort: 'default',
  page: 1,
}

export default function Events() {
  const [filters, setFilters] = useState(defaultFilters)
  const [data, setData] = useState({ items: [], total: 0, pages: 1 })
  const [error, setError] = useState('')

  useEffect(() => {
    const params = new URLSearchParams()
    if (filters.search.trim()) params.set('search', filters.search.trim())
    if (filters.format) params.set('format', filters.format)
    if (filters.state) params.set('state', filters.state)
    if (filters.sort !== 'default') params.set('sort', filters.sort)
    params.set('page', String(filters.page))

    apiRequest(`/events?${params}`)
      .then(setData)
      .catch((requestError) => setError(requestError.message))
  }, [filters])

  const changeFilter = (name, value) => {
    setFilters((current) => ({ ...current, [name]: value, page: 1 }))
  }

  const statusClass = (state) => `status-badge status-${state.toLowerCase()}`

  return (
    <section>
      <div className="page-header">
        <div>
          <span className="eyebrow">Festival catalog</span>
          <h1>Events</h1>
          <p>Explore workshops and competitions using the current festival clock.</p>
        </div>
      </div>
      <div className="toolbar">
        <div className="search-field">
          <Icon name="search" size={18} />
          <input
            aria-label="Event title search"
            placeholder="Search event title"
            value={filters.search}
            onChange={(event) => changeFilter('search', event.target.value)}
          />
        </div>
        <select aria-label="Format filter" value={filters.format} onChange={(event) => changeFilter('format', event.target.value)}>
          <option value="">All formats</option>
          <option value="Workshop">Workshop</option>
          <option value="Competition">Competition</option>
        </select>
        <select aria-label="State filter" value={filters.state} onChange={(event) => changeFilter('state', event.target.value)}>
          <option value="">All states</option>
          <option value="Upcoming">Upcoming</option>
          <option value="Open">Open</option>
          <option value="Closed">Closed</option>
        </select>
        <select aria-label="Sort events" value={filters.sort} onChange={(event) => changeFilter('sort', event.target.value)}>
          <option value="default">Default order</option>
          <option value="fee-asc">Fee: low to high</option>
          <option value="fee-desc">Fee: high to low</option>
          <option value="closing-asc">Closing time: earliest</option>
          <option value="closing-desc">Closing time: latest</option>
        </select>
        <button className="button secondary" type="button" onClick={() => setFilters(defaultFilters)}>
          Clear Filters
        </button>
      </div>
      {error && <p className="error">{error}</p>}
      <p className="count">{data.total} matching events</p>
      <div className="catalog-grid">
        {data.items.map((event) => (
          <article className="event-card" key={event.code}>
            <div className="event-card-top">
              <span className="event-code">{event.code}</span>
              <span className={statusClass(event.state)}>{event.state}</span>
            </div>
            <h2><Link to={`/events/${event.code}`}>{event.title}</Link></h2>
            <p className="event-format">{event.format}</p>
            <div className="event-card-details">
              <div><span>Registration fee</span><strong>{formatFee(event.fee)}</strong></div>
              <div><span>Closing time</span><strong>{formatDateTime(event.closing)}</strong></div>
            </div>
            <Link className="button secondary" to={`/events/${event.code}`}>View details <Icon name="arrow" size={16} /></Link>
          </article>
        ))}
      </div>
      {!data.items.length && <div className="empty-state"><Icon name="search" size={28} /><p>No matching events.</p></div>}
      <div className="pagination">
        <button type="button" disabled={filters.page <= 1} onClick={() => setFilters((current) => ({ ...current, page: current.page - 1 }))}>Previous</button>
        <span>Page {filters.page} of {data.pages}</span>
        <button type="button" disabled={filters.page >= data.pages} onClick={() => setFilters((current) => ({ ...current, page: current.page + 1 }))}>Next</button>
      </div>
    </section>
  )
}