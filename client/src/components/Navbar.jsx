import { useState } from 'react'
import { Link, NavLink } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'

export default function Navbar() {
  const { user, signOut } = useAuth()
  const [logoutError, setLogoutError] = useState('')

  const handleSignOut = async () => {
    setLogoutError('')
    try {
      await signOut()
    } catch (error) {
      setLogoutError(error.message)
    }
  }

  return (
    <header className="navbar">
      <Link className="brand" to="/">
        University Technology Festival
      </Link>
      <nav aria-label="Main navigation">
        <NavLink to="/">Home</NavLink>
        <NavLink to="/events">Events</NavLink>
        {user?.role === 'Participant' && (
          <>
            <NavLink to="/participant-dashboard">Participant Dashboard</NavLink>
            <NavLink to="/my-profile">My Profile</NavLink>
          </>
        )}
        {user?.role === 'Organizer' && (
          <>
            <NavLink to="/organizer-dashboard">Organizer Dashboard</NavLink>
            <NavLink to="/manage-events">Manage Events</NavLink>
          </>
        )}
        {user?.role === 'Admin' && (
          <>
            <NavLink to="/admin-dashboard">Admin Dashboard</NavLink>
            <NavLink to="/users">Users</NavLink>
          </>
        )}
        {!user && (
          <>
            <NavLink to="/register">Register</NavLink>
            <NavLink to="/sign-in">Sign In</NavLink>
          </>
        )}
        {user && (
          <button className="link-button" type="button" onClick={handleSignOut}>
            Sign Out
          </button>
        )}
      </nav>
      {logoutError && <p className="error" role="alert">{logoutError}</p>}
      {user && (
        <div className="identity">
          {user.name} ({user.role})
        </div>
      )}
    </header>
  )
}