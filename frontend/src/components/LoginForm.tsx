import { useEffect, useRef, useState, type FormEvent } from 'react'
import { getConnectionErrorMessage } from '../services/api'
import { login } from '../services/auth'
import type { AuthUser } from '../types/auth'

type LoginFormProps = {
  onAuthenticated: (user: AuthUser) => void
}

function LoginForm({ onAuthenticated }: LoginFormProps) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting) return

    setSubmitting(true)
    setError('')
    try {
      const user = await login(email.trim(), password)
      if (!mountedRef.current) return
      setPassword('')
      onAuthenticated(user)
    } catch (failure: unknown) {
      if (mountedRef.current) setError(getConnectionErrorMessage(failure))
    } finally {
      if (mountedRef.current) setSubmitting(false)
    }
  }

  return (
    <main className="auth-content">
      <section className="panel login-panel" aria-labelledby="login-title">
        <div className="panel-heading">
          <div className="heading-icon heading-icon--violet" aria-hidden="true">↗</div>
          <div>
            <p className="section-kicker">Acceso corporativo</p>
            <h1 id="login-title">Inicia sesión en NexoDesk</h1>
          </div>
        </div>

        <form className="ticket-form" onSubmit={handleSubmit}>
          <div className="field-group">
            <label htmlFor="login-email">Correo electrónico</label>
            <input
              id="login-email"
              name="email"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              autoComplete="username"
              maxLength={320}
              required
            />
          </div>

          <div className="field-group">
            <label htmlFor="login-password">Contraseña</label>
            <input
              id="login-password"
              name="password"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="current-password"
              maxLength={1024}
              required
            />
          </div>

          {error && <p className="form-message form-message--error" role="alert">{error}</p>}

          <button className="primary-button submit-button" type="submit" disabled={submitting}>
            {submitting ? 'Iniciando sesión…' : 'Iniciar sesión'}
            {!submitting && <span aria-hidden="true">→</span>}
          </button>
        </form>
      </section>
    </main>
  )
}

export default LoginForm
