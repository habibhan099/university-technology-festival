import { NavLink } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import Icon from './Icons'

const roleLinks = {
  Participant: [
    { to: '/participant-dashboard', label: 'Participant Dashboard', icon: 'dashboard' },
    { to: '/my-profile', label: 'My Profile', icon: 'profile' },
  ],
  Organizer: [
    { to: '/organizer-dashboard', label: 'Organizer Dashboard', icon: 'dashboard' },
    { to: '/manage-events', label: 'Manage Events', icon: 'manage' },
  ],
  Judge: [
    { to: '/judge-dashboard', label: 'Judge Dashboard', icon: 'dashboard' },
  ],
  Admin: [
    { to: '/admin-dashboard', label: 'Admin Dashboard', icon: 'dashboard' },
    { to: '/users', label: 'Users', icon: 'users' },
  ],
}

export default function DashboardShell({ eyebrow, title, description, children }) {
  const { user } = useAuth()
  const links = roleLinks[user?.role] || []

  return (
    <div className="dashboard-layout">
      <aside className="dashboard-sidebar">
        <div className="sidebar-profile">
          <div className="avatar">{user?.name?.charAt(0)?.toUpperCase() || 'U'}</div>
          <div>
            <strong>{user?.name}</strong>
            <span>{user?.role}</span>
          </div>
        </div>
        <nav aria-label="Dashboard navigation">
          {links.map((link) => (
            <NavLink key={link.to} to={link.to}>
              <Icon name={link.icon} size={18} />
              <span>{link.label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-footer">
          <Icon name="shield" size={18} />
          <span>Secure role-based workspace</span>
        </div>
      </aside>
      <div className="dashboard-content">
        <header className="dashboard-header">
          {eyebrow && <span className="eyebrow">{eyebrow}</span>}
          <h1>{title}</h1>
          {description && <p>{description}</p>}
        </header>
        {children}
      </div>
    </div>
  )
}
