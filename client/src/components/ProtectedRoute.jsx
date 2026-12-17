import { Navigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'

export default function ProtectedRoute({ roles, children }) {
  const { user, isLoading } = useAuth()

  if (isLoading) {
    return <p className="muted">Verifying access...</p>
  }

  if (!user) {
    return <Navigate to="/sign-in" replace />
  }

  if (roles && !roles.includes(user.role)) {
    return <Navigate to="/" replace />
  }

  return children
}
