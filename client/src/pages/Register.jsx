import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import Icon from '../components/Icons'
import { useAuth } from '../context/AuthContext'

export default function Register() {
  const { register } = useAuth()
  const navigate = useNavigate()
  const [form, setForm] = useState({
    name: '',
    email: '',
    password: '',
    university: '',
    academicDivision: '',
  })
  const [error, setError] = useState('')

  const submit = async (event) => {
    event.preventDefault()
    setError('')
    try {
      await register({ ...form, role: 'Participant' })
      navigate('/participant-dashboard', { replace: true })
    } catch (requestError) {
      setError(requestError.message)
    }
  }

  return (
    <section className="auth-shell">
      <div className="auth-intro">
        <span className="eyebrow">Participant access</span>
        <h1>Create your festival account.</h1>
        <p>Register as a Participant to view open events and manage your personal profile.</p>
        <div className="auth-feature"><Icon name="users" size={18} /> Participant account only</div>
        <div className="auth-feature"><Icon name="ticket" size={18} /> Explore the complete event catalog</div>
      </div>
      <div className="auth-panel">
        <h2>Register</h2>
        <p>Complete the required participant details.</p>
        <form className="stack" onSubmit={submit}>
          <label>Name<input required autoComplete="name" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></label>
          <label>Email<input type="email" required autoComplete="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} /></label>
          <label>Password<input type="password" required autoComplete="new-password" value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} /></label>
          <label>University<input required value={form.university} onChange={(event) => setForm({ ...form, university: event.target.value })} /></label>
          <label>Academic Division
            <select required value={form.academicDivision} onChange={(event) => setForm({ ...form, academicDivision: event.target.value })}>
              <option value="">Select division</option>
              <option value="A">A</option>
              <option value="B">B</option>
              <option value="C">C</option>
            </select>
          </label>
          {error && <p className="error">{error}</p>}
          <button className="button" type="submit">Register <Icon name="arrow" size={17} /></button>
        </form>
      </div>
    </section>
  )
}