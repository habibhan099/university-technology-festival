import { useEffect, useState } from 'react'
import DashboardShell from '../components/DashboardShell'
import Icon from '../components/Icons'
import { apiRequest } from '../services/api'

export default function Users() {
  const [search, setSearch] = useState('')
  const [role, setRole] = useState('')
  const [users, setUsers] = useState([])
  const [error, setError] = useState('')

  useEffect(() => {
    const params = new URLSearchParams()
    if (search.trim()) params.set('search', search.trim())
    if (role) params.set('role', role)
    apiRequest(`/users?${params}`)
      .then(setUsers)
      .catch((requestError) => setError(requestError.message))
  }, [search, role])

  return (
    <DashboardShell
      eyebrow="Admin workspace"
      title="Users"
      description="Search accounts by name or email and filter by role."
    >
      {error && <p className="error">{error}</p>}
      <div className="toolbar">
        <div className="search-field">
          <Icon name="search" size={18} />
          <input aria-label="Search name or email" placeholder="Search name or email" value={search} onChange={(event) => setSearch(event.target.value)} />
        </div>
        <select value={role} onChange={(event) => setRole(event.target.value)}>
          <option value="">All roles</option>
          <option>Participant</option>
          <option>Organizer</option>
          <option>Judge</option>
          <option>Admin</option>
        </select>
      </div>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Profile ID</th><th>Name</th><th>Email</th><th>Role</th></tr></thead>
          <tbody>
            {users.map((user) => (
              <tr key={user.id}><td>{user.id}</td><td>{user.name}</td><td>{user.email}</td><td><span className="status-badge status-upcoming">{user.role}</span></td></tr>
            ))}
          </tbody>
        </table>
      </div>
      {!users.length && <div className="empty-state"><Icon name="users" size={28} /><p>No users found.</p></div>}
    </DashboardShell>
  )
}