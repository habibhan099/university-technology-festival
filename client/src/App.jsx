import { BrowserRouter, Route, Routes } from 'react-router-dom'
import Navbar from './components/Navbar'
import ProtectedRoute from './components/ProtectedRoute'
import AuthProvider from './context/AuthProvider'
import AdminDashboard from './pages/AdminDashboard'
import EventDetails from './pages/EventDetails'
import Events from './pages/Events'
import Home from './pages/Home'
import JudgeDashboard from './pages/JudgeDashboard'
import ManageEvents from './pages/ManageEvents'
import MyProfile from './pages/MyProfile'
import OrganizerDashboard from './pages/OrganizerDashboard'
import ParticipantDashboard from './pages/ParticipantDashboard'
import Register from './pages/Register'
import SignIn from './pages/SignIn'
import Users from './pages/Users'
import NotFound from './pages/NotFound'
import './App.css'

function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Navbar />
        <main className="page-shell">
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/events" element={<Events />} />
            <Route path="/events/:code" element={<EventDetails />} />
            <Route path="/sign-in" element={<SignIn />} />
            <Route path="/register" element={<Register />} />
            <Route
              path="/participant-dashboard"
              element={
                <ProtectedRoute roles={['Participant']}>
                  <ParticipantDashboard />
                </ProtectedRoute>
              }
            />
            <Route
              path="/my-profile"
              element={
                <ProtectedRoute roles={['Participant']}>
                  <MyProfile />
                </ProtectedRoute>
              }
            />
            <Route
              path="/organizer-dashboard"
              element={
                <ProtectedRoute roles={['Organizer']}>
                  <OrganizerDashboard />
                </ProtectedRoute>
              }
            />
            <Route
              path="/manage-events"
              element={
                <ProtectedRoute roles={['Organizer']}>
                  <ManageEvents />
                </ProtectedRoute>
              }
            />
            <Route path="/judge-dashboard" element={<ProtectedRoute roles={['Judge']}><JudgeDashboard /></ProtectedRoute>} />
            <Route
              path="/admin-dashboard"
              element={
                <ProtectedRoute roles={['Admin']}>
                  <AdminDashboard />
                </ProtectedRoute>
              }
            />
            <Route
              path="/users"
              element={
                <ProtectedRoute roles={['Admin']}>
                  <Users />
                </ProtectedRoute>
              }
            />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </main>
      </AuthProvider>
    </BrowserRouter>
  )
}

export default App
