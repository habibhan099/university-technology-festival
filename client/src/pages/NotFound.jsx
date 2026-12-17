import { Link } from 'react-router-dom'

export default function NotFound() {
  return (
    <section className="empty-state">
      <h1>Page not found</h1>
      <p>The page you requested does not exist.</p>
      <Link className="button" to="/">Return home</Link>
    </section>
  )
}
