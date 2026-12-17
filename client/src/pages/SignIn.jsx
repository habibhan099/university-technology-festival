import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import Icon from '../components/Icons'
import { useAuth } from '../context/AuthContext'

export default function SignIn() {
  const { signIn } = useAuth()
  const navigate = useNavigate()
  const [form, setForm] = useState({ email: '', password: '' })
  const [error, setError] = useState('')

  const submit = async (event) => {
    event.preventDefault()
    setError('')
    try {
      const user = await signIn(form.email, form.password)
      const destinations = {
        Participant: '/participant-dashboard',
        Organizer: '/organizer-dashboard',
        Admin: '/admin-dashboard',
        Judge: '/',
      }
      navigate(destinations[user.role] || '/', { replace: true })
    } catch (requestError) {
      setError(requestError.message)
    }
  }

  return (
    <section className="auth-shell">
      <div className="auth-intro">
        <span className="eyebrow">Welcome back</span>
        <h1>Sign in to your festival workspace.</h1>
        <p>Access the dashboard assigned to your role and continue managing your festival experience.</p>
        <div className="auth-feature"><Icon name="shield" size={18} /> Secure role-based access</div>
        <div className="auth-feature"><Icon name="spark" size={18} /> One account, one clear workspace</div>
      </div>
      <div className="auth-panel">
        <h2>Sign In</h2>
        <p>Enter your registered email and password.</p>
        <form className="stack" onSubmit={submit}>
          <label>Email<input type="email" required autoComplete="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} /></label>
          <label>Password<input type="password" required autoComplete="current-password" value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} /></label>
          {error && <p className="error">{error}</p>}
          <button className="button" type="submit">Sign In <Icon name="arrow" size={17} /></button>
        </form>
      </div>
    </section>
  )
}