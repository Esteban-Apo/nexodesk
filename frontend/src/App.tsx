import { useCallback, useEffect, useRef, useState, type FormEvent, type MouseEvent } from 'react'
import './App.css'
import {
  ApiError,
  API_BASE_URL,
  getConnectionErrorMessage,
  isRecord,
  SESSION_EXPIRED_EVENT,
} from './services/api'
import { getCurrentUser, logout } from './services/auth'
import { createTicket, getTickets, getUnassignedTickets } from './services/tickets'
import TicketDetail from './components/TicketDetail'
import LoginForm from './components/LoginForm'
import UserManagement from './components/UserManagement'
import TechnicianWorkload from './components/TechnicianWorkload'
import type { AuthUser, UserRole } from './types/auth'
import {
  priorityLabels,
  statusLabels,
  ticketPriorities,
  type Ticket,
  type TicketPriority,
} from './types/ticket'

type HealthResponse = {
  status: 'ok'
  service: string
  timestamp: string
}

type HealthState =
  | { status: 'checking' }
  | { status: 'available'; service: string; checkedAt: Date }
  | { status: 'unavailable'; message: string }

type AuthenticationState =
  | { status: 'checking' }
  | { status: 'signed-out' }
  | { status: 'signed-in'; user: AuthUser }
  | { status: 'error'; message: string }

const dateFormatter = new Intl.DateTimeFormat('es', {
  dateStyle: 'medium',
  timeStyle: 'short',
})

const roleLabels: Record<UserRole, string> = {
  REQUESTER: 'Solicitante',
  TECHNICIAN: 'Técnico',
  ADMIN: 'Administrador',
}

function readTicketCode(path: string): string | null {
  const match = path.match(/^\/tickets\/([^/]+)\/?$/)
  if (!match) return null

  try {
    return decodeURIComponent(match[1])
  } catch {
    return null
  }
}

function isHealthResponse(value: unknown): value is HealthResponse {
  return (
    isRecord(value) &&
    value.status === 'ok' &&
    typeof value.service === 'string' &&
    typeof value.timestamp === 'string' &&
    !Number.isNaN(Date.parse(value.timestamp))
  )
}

function App() {
  const [path, setPath] = useState(() => window.location.pathname)
  const [health, setHealth] = useState<HealthState>({ status: 'checking' })
  const [healthCheckNumber, setHealthCheckNumber] = useState(0)
  const [authState, setAuthState] = useState<AuthenticationState>({ status: 'checking' })
  const [authCheckNumber, setAuthCheckNumber] = useState(0)
  const [logoutInProgress, setLogoutInProgress] = useState(false)
  const [logoutError, setLogoutError] = useState('')
  const [tickets, setTickets] = useState<Ticket[]>([])
  const [ticketsLoading, setTicketsLoading] = useState(true)
  const [ticketsError, setTicketsError] = useState('')
  const [unassignedTickets, setUnassignedTickets] = useState<Ticket[]>([])
  const [unassignedLoading, setUnassignedLoading] = useState(false)
  const [unassignedError, setUnassignedError] = useState('')
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [priority, setPriority] = useState<TicketPriority>('MEDIUM')
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const [createdCode, setCreatedCode] = useState('')
  const mountedRef = useRef(true)
  const ticketsControllerRef = useRef<AbortController | null>(null)
  const unassignedControllerRef = useRef<AbortController | null>(null)
  const createControllerRef = useRef<AbortController | null>(null)
  const isAdminSession = authState.status === 'signed-in' && authState.user.role === 'ADMIN'

  const navigateTo = useCallback((nextPath: string) => {
    const previousPath = window.location.pathname
    if (previousPath !== nextPath) window.history.pushState({}, '', nextPath)
    if (nextPath === '/' && previousPath !== '/') {
      setTicketsLoading(true)
      setTicketsError('')
    }
    setPath(nextPath)
  }, [])

  function handleInternalLink(event: MouseEvent<HTMLAnchorElement>, nextPath: string) {
    if (
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) return

    event.preventDefault()
    navigateTo(nextPath)
  }

  function renderTicketList(items: Ticket[], ariaLabel: string) {
    return (
      <ul className="ticket-list" aria-label={ariaLabel}>
        {items.map((ticket) => (
          <li className="ticket-item" key={ticket.id}>
            <a
              className="ticket-link"
              href={`/tickets/${encodeURIComponent(ticket.code)}`}
              onClick={(event) => handleInternalLink(event, `/tickets/${encodeURIComponent(ticket.code)}`)}
            >
              <div className="ticket-item-topline">
                <span className="ticket-code">{ticket.code}</span>
                <time dateTime={ticket.createdAt}>{dateFormatter.format(new Date(ticket.createdAt))}</time>
              </div>
              <h3>{ticket.title}</h3>
              <p className="ticket-description">{ticket.description}</p>
              <div className="ticket-meta">
                <span className={`ticket-badge ticket-badge--priority-${ticket.priority.toLowerCase()}`}>
                  <span className="badge-dot" aria-hidden="true" />
                  {priorityLabels[ticket.priority]}
                </span>
                <span className={`ticket-badge ticket-badge--status-${ticket.status.toLowerCase()}`}>
                  {statusLabels[ticket.status]}
                </span>
                <span className="ticket-badge">
                  {ticket.assignedTechnician ? `Técnico: ${ticket.assignedTechnician.name}` : 'Sin asignar'}
                </span>
              </div>
            </a>
          </li>
        ))}
      </ul>
    )
  }

  const refreshTickets = useCallback(async () => {
    ticketsControllerRef.current?.abort()
    unassignedControllerRef.current?.abort()
    const controller = new AbortController()
    const unassignedController = isAdminSession ? new AbortController() : null
    ticketsControllerRef.current = controller
    unassignedControllerRef.current = unassignedController
    setTicketsLoading(true)
    setTicketsError('')
    if (isAdminSession) {
      setUnassignedLoading(true)
      setUnassignedError('')
    }

    const ticketsRequest = getTickets(controller.signal)
      .then((latestTickets) => {
        if (!controller.signal.aborted && mountedRef.current) setTickets(latestTickets)
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted && mountedRef.current) setTicketsError(getConnectionErrorMessage(error))
      })
      .finally(() => {
        if (!controller.signal.aborted && mountedRef.current) setTicketsLoading(false)
        if (ticketsControllerRef.current === controller) ticketsControllerRef.current = null
      })

    const unassignedRequest = unassignedController
      ? getUnassignedTickets(unassignedController.signal)
          .then((latestTickets) => {
            if (!unassignedController.signal.aborted && mountedRef.current) setUnassignedTickets(latestTickets)
          })
          .catch((error: unknown) => {
            if (!unassignedController.signal.aborted && mountedRef.current) setUnassignedError(getConnectionErrorMessage(error))
          })
          .finally(() => {
            if (!unassignedController.signal.aborted && mountedRef.current) setUnassignedLoading(false)
            if (unassignedControllerRef.current === unassignedController) unassignedControllerRef.current = null
          })
      : Promise.resolve()

    await Promise.all([ticketsRequest, unassignedRequest])
  }, [isAdminSession])

  useEffect(() => {
    mountedRef.current = true
    function handlePopState() {
      if (window.location.pathname === '/') {
        setTicketsLoading(true)
        setTicketsError('')
      }
      setPath(window.location.pathname)
    }

    window.addEventListener('popstate', handlePopState)
    return () => {
      window.removeEventListener('popstate', handlePopState)
      mountedRef.current = false
      ticketsControllerRef.current?.abort()
      unassignedControllerRef.current?.abort()
      createControllerRef.current?.abort()
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    void getCurrentUser(controller.signal)
      .then((user) => {
        if (controller.signal.aborted || !mountedRef.current) return
        setAuthState(user ? { status: 'signed-in', user } : { status: 'signed-out' })
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted || !mountedRef.current) return
        setAuthState({ status: 'error', message: getConnectionErrorMessage(error) })
      })

    return () => controller.abort()
  }, [authCheckNumber])

  useEffect(() => {
    function handleSessionExpired() {
      if (!mountedRef.current) return
      ticketsControllerRef.current?.abort()
      unassignedControllerRef.current?.abort()
      createControllerRef.current?.abort()
      setTickets([])
      setUnassignedTickets([])
      setAuthState({ status: 'signed-out' })
    }

    window.addEventListener(SESSION_EXPIRED_EVENT, handleSessionExpired)
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, handleSessionExpired)
  }, [])

  useEffect(() => {
    if (path !== '/' || authState.status !== 'signed-in') return
    const refreshHandle = window.setTimeout(() => void refreshTickets(), 0)
    return () => {
      window.clearTimeout(refreshHandle)
      ticketsControllerRef.current?.abort()
      unassignedControllerRef.current?.abort()
    }
  }, [path, authState.status, refreshTickets])

  useEffect(() => {
    const controller = new AbortController()

    async function checkHealth() {
      try {
        const response = await fetch(`${API_BASE_URL}/api/health`, { signal: controller.signal })
        if (!response.ok) throw new ApiError(`La API respondió con HTTP ${response.status}.`, response.status)

        let payload: unknown
        try {
          payload = await response.json()
        } catch {
          throw new ApiError('La API devolvió una respuesta JSON inválida.')
        }
        if (!isHealthResponse(payload)) {
          throw new ApiError('La respuesta de salud de la API no tiene el formato esperado.')
        }

        if (!controller.signal.aborted && mountedRef.current) {
          setHealth({
            status: 'available',
            service: payload.service,
            checkedAt: new Date(payload.timestamp),
          })
        }
      } catch (error) {
        if (controller.signal.aborted || !mountedRef.current) return
        setHealth({ status: 'unavailable', message: getConnectionErrorMessage(error) })
      }
    }

    void checkHealth()
    return () => controller.abort()
  }, [healthCheckNumber])

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (createControllerRef.current) return

    const trimmedTitle = title.trim()
    const trimmedDescription = description.trim()
    if (!trimmedTitle || !trimmedDescription) {
      setSubmitError('Completa el título y la descripción antes de enviar.')
      return
    }

    const controller = new AbortController()
    createControllerRef.current = controller
    setSubmitting(true)
    setSubmitError('')
    setCreatedCode('')

    try {
      const createdTicket = await createTicket(
        { title: trimmedTitle, description: trimmedDescription, priority },
        controller.signal,
      )
      if (!controller.signal.aborted && mountedRef.current) {
        setCreatedCode(createdTicket.code)
        setTitle('')
        setDescription('')
        setPriority('MEDIUM')
        await refreshTickets()
      }
    } catch (error) {
      if (!controller.signal.aborted && mountedRef.current) {
        setSubmitError(getConnectionErrorMessage(error))
      }
    } finally {
      if (createControllerRef.current === controller) createControllerRef.current = null
      if (!controller.signal.aborted && mountedRef.current) setSubmitting(false)
    }
  }

  async function handleLogout() {
    if (logoutInProgress) return
    setLogoutInProgress(true)
    setLogoutError('')
    try {
      await logout()
      if (!mountedRef.current) return
      ticketsControllerRef.current?.abort()
      unassignedControllerRef.current?.abort()
      createControllerRef.current?.abort()
      setTickets([])
      setUnassignedTickets([])
      setAuthState({ status: 'signed-out' })
    } catch (error: unknown) {
      if (mountedRef.current) setLogoutError(getConnectionErrorMessage(error))
    } finally {
      if (mountedRef.current) setLogoutInProgress(false)
    }
  }

  const ticketCode = readTicketCode(path)
  const currentUser = authState.status === 'signed-in' ? authState.user : null
  const canCreateTickets = currentUser?.role === 'REQUESTER' || currentUser?.role === 'ADMIN'
  const canChangeTicketStatus = currentUser?.role === 'TECHNICIAN'

  return (
    <div className="app-shell">
      <header className="topbar">
        <a
          className="brand"
          href="/"
          aria-label="NexoDesk, inicio"
          onClick={(event) => handleInternalLink(event, '/')}
        >
          <span className="brand-mark" aria-hidden="true">N</span>
          <span>Nexo<span className="brand-light">Desk</span></span>
        </a>

        {currentUser && (
          <nav className="primary-nav" aria-label="Navegación principal">
            <a
              className={`primary-nav-link${path !== '/admin/users' ? ' primary-nav-link--active' : ''}`}
              href="/"
              aria-current={path !== '/admin/users' ? 'page' : undefined}
              onClick={(event) => handleInternalLink(event, '/')}
            >
              <span className="primary-nav-icon" aria-hidden="true">▦</span>
              Dashboard
            </a>
            {currentUser.role === 'ADMIN' && (
              <a
                className={`primary-nav-link${path === '/admin/users' ? ' primary-nav-link--active' : ''}`}
                href="/admin/users"
                aria-current={path === '/admin/users' ? 'page' : undefined}
                onClick={(event) => handleInternalLink(event, '/admin/users')}
              >
                <span className="primary-nav-icon" aria-hidden="true">♙</span>
                Directorio de usuarios
              </a>
            )}
          </nav>
        )}

        <div className="topbar-right">
          <div className="header-utilities">
            <div className={`api-indicator api-indicator--${health.status}`} aria-live="polite">
              <span className="api-dot" aria-hidden="true" />
              <span className="api-indicator-label">
                {health.status === 'checking' && 'Comprobando API'}
                {health.status === 'available' && 'API disponible'}
                {health.status === 'unavailable' && 'API no disponible'}
              </span>
              {health.status === 'available' && (
                <span className="api-service" title={health.service}>{health.service}</span>
              )}
              {health.status === 'available' && (
                <span className="api-checked">{dateFormatter.format(health.checkedAt)}</span>
              )}
              <button
                className="api-refresh"
                type="button"
                onClick={() => {
                  setHealth({ status: 'checking' })
                  setHealthCheckNumber((current) => current + 1)
                }}
                disabled={health.status === 'checking'}
                aria-label="Volver a comprobar la conexión con la API"
              >
                <span aria-hidden="true">↻</span>
              </button>
              {health.status === 'unavailable' && <span className="sr-only">{health.message}</span>}
              {health.status === 'available' && (
                <span className="sr-only">Última comprobación: {dateFormatter.format(health.checkedAt)}</span>
              )}
            </div>
            {currentUser && (
              <button
                className="logout-button"
                type="button"
                onClick={() => void handleLogout()}
                disabled={logoutInProgress}
              >
                {logoutInProgress ? 'Cerrando…' : 'Cerrar sesión'}
              </button>
            )}
          </div>

          {currentUser && (
            <div className="profile-summary" aria-label={`Perfil de ${currentUser.name}, ${roleLabels[currentUser.role]}`}>
              <span className="profile-avatar" aria-hidden="true">
                <svg viewBox="0 0 24 24" focusable="false">
                  <circle cx="12" cy="8" r="4" />
                  <path d="M4.5 20a7.5 7.5 0 0 1 15 0" />
                </svg>
              </span>
              <span className="profile-copy">
                <span className="account-name">{currentUser.name}</span>
                <span className="account-role">{roleLabels[currentUser.role]}</span>
              </span>
            </div>
          )}
        </div>
      </header>

      {logoutError && authState.status === 'signed-in' && (
        <p className="logout-message" role="alert">{logoutError}</p>
      )}

      {authState.status === 'checking' ? (
        <main className="auth-content" aria-live="polite">
          <section className="panel auth-state-panel" role="status">
            <span className="spinner" aria-hidden="true" />
            <p>Comprobando tu sesión…</p>
          </section>
        </main>
      ) : authState.status === 'error' ? (
        <main className="auth-content">
          <section className="panel auth-state-panel" role="alert">
            <h1>No pudimos comprobar tu sesión</h1>
            <p>{authState.message}</p>
            <button
              className="secondary-button"
              type="button"
              onClick={() => {
                setAuthState({ status: 'checking' })
                setAuthCheckNumber((value) => value + 1)
              }}
            >
              Intentar de nuevo
            </button>
          </section>
        </main>
      ) : authState.status === 'signed-out' ? (
        <>
          <LoginForm onAuthenticated={(user) => {
            setTicketsLoading(true)
            setAuthState({ status: 'signed-in', user })
          }} />
        </>
      ) : path === '/' ? <main id="inicio" className="page-content">
        <section className="page-intro" aria-labelledby="page-title">
          <p className="eyebrow"><span className="eyebrow-line" /> Centro de soporte</p>
          <h1 id="page-title">¿En qué podemos ayudarte?</h1>
          <p className="page-description">
            {currentUser?.role === 'TECHNICIAN'
              ? 'Revisa los tickets asignados, actualiza su estado y prioridad, y registra las soluciones.'
              : currentUser?.role === 'ADMIN'
                ? 'Consulta el estado de todos los casos, asigna técnicos y revisa su carga de trabajo.'
                : 'Crea una solicitud y nuestro equipo te ayudará a resolverla.'}
          </p>
        </section>

        {isAdminSession && (
          <section className="panel tickets-panel admin-unassigned-panel" aria-labelledby="unassigned-tickets-title">
            <div className="panel-heading tickets-heading">
              <div className="heading-icon heading-icon--violet" aria-hidden="true">↗</div>
              <div className="tickets-heading-copy">
                <p className="section-kicker">Bandeja de administración</p>
                <h2 id="unassigned-tickets-title">Tickets sin asignar</h2>
              </div>
              <span className="ticket-count" aria-label={`${unassignedTickets.length} tickets sin asignar`}>
                {unassignedTickets.length}
              </span>
              <button
                className="refresh-button"
                type="button"
                onClick={() => void refreshTickets()}
                disabled={ticketsLoading || unassignedLoading}
                aria-label="Actualizar tickets sin asignar"
              >
                <span aria-hidden="true">↻</span>
                <span className="refresh-button-label">Actualizar</span>
              </button>
            </div>
            {unassignedError && <p className="form-message form-message--error" role="alert">{unassignedError}</p>}
            {unassignedLoading && unassignedTickets.length === 0 && (
              <div className="list-state" role="status"><span className="spinner" aria-hidden="true" /><p>Cargando tickets sin asignar…</p></div>
            )}
            {!unassignedLoading && !unassignedError && unassignedTickets.length === 0 && (
              <div className="list-state empty-state">
                <span className="empty-illustration" aria-hidden="true">✓</span>
                <h3>La bandeja está al día</h3>
                <p>Los nuevos tickets sin técnico aparecerán aquí.</p>
              </div>
            )}
            {unassignedTickets.length > 0 && renderTicketList(unassignedTickets, 'Tickets sin asignar')}
          </section>
        )}

        {isAdminSession && <TechnicianWorkload />}

        <div className={`workspace-grid${canCreateTickets ? '' : ' workspace-grid--list-only'}`}>
          {canCreateTickets && (
          <section className="panel create-panel" aria-labelledby="create-title">
            <div className="panel-heading">
              <div className="heading-icon heading-icon--violet" aria-hidden="true">＋</div>
              <div>
                <p className="section-kicker">Nueva solicitud</p>
                <h2 id="create-title">Cuéntanos qué necesitas</h2>
              </div>
            </div>

            <form className="ticket-form" onSubmit={handleSubmit}>
              <div className="field-group">
                <label htmlFor="ticket-title">Título</label>
                <input
                  id="ticket-title"
                  name="title"
                  type="text"
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  placeholder="Ej. No puedo acceder a mi cuenta"
                  maxLength={200}
                  autoComplete="off"
                  required
                />
                <span className="field-hint">Resume el problema en una frase.</span>
              </div>

              <div className="field-group">
                <label htmlFor="ticket-description">Descripción</label>
                <textarea
                  id="ticket-description"
                  name="description"
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  placeholder="Incluye los detalles que nos ayuden a entender lo que ocurre…"
                  rows={5}
                  required
                />
                <span className="field-hint">No incluyas contraseñas ni información sensible.</span>
              </div>

              <div className="field-group priority-field">
                <label htmlFor="ticket-priority">Prioridad</label>
                <select
                  id="ticket-priority"
                  name="priority"
                  value={priority}
                  onChange={(event) => {
                    const selectedPriority = ticketPriorities.find(
                      (item) => item === event.target.value,
                    )
                    if (selectedPriority) setPriority(selectedPriority)
                  }}
                >
                  {ticketPriorities.map((value) => (
                    <option key={value} value={value}>{priorityLabels[value]}</option>
                  ))}
                </select>
              </div>

              {submitError && <p className="form-message form-message--error" role="alert">{submitError}</p>}
              {createdCode && (
                <p className="form-message form-message--success" role="status">
                  Solicitud creada correctamente. Tu código es <strong>{createdCode}</strong>.
                </p>
              )}

              <button className="primary-button submit-button" type="submit" disabled={submitting}>
                {submitting ? 'Enviando solicitud…' : 'Enviar solicitud'}
                {!submitting && <span aria-hidden="true">→</span>}
              </button>
            </form>
          </section>
          )}

          <section className="panel tickets-panel" aria-labelledby="tickets-title">
            <div className="panel-heading tickets-heading">
              <div className="heading-icon heading-icon--blue" aria-hidden="true">▤</div>
              <div className="tickets-heading-copy">
                <p className="section-kicker">Seguimiento</p>
                <h2 id="tickets-title">
                  {currentUser?.role === 'ADMIN' ? 'Todos los tickets' : currentUser?.role === 'TECHNICIAN' ? 'Tickets asignados a mí' : 'Mis solicitudes'}
                </h2>
              </div>
              <button
                className="refresh-button"
                type="button"
                onClick={() => void refreshTickets()}
                disabled={ticketsLoading || unassignedLoading}
                aria-label="Actualizar lista de solicitudes"
              >
                <span aria-hidden="true">↻</span>
                <span className="refresh-button-label">Actualizar</span>
              </button>
            </div>

            {ticketsLoading && tickets.length === 0 && (
              <div className="list-state" role="status">
                <span className="spinner" aria-hidden="true" />
                <p>Cargando solicitudes…</p>
              </div>
            )}

            {ticketsError && (
              <div className="list-state list-state--error" role="alert">
                <span className="state-symbol" aria-hidden="true">!</span>
                <h3>No pudimos cargar las solicitudes</h3>
                <p>{ticketsError}</p>
                <button className="secondary-button" type="button" onClick={() => void refreshTickets()}>
                  Intentar de nuevo
                </button>
              </div>
            )}

            {!ticketsLoading && !ticketsError && tickets.length === 0 && (
              <div className="list-state empty-state">
                <span className="empty-illustration" aria-hidden="true">✳</span>
                <h3>Aún no hay solicitudes</h3>
                <p>{currentUser?.role === 'TECHNICIAN'
                  ? 'Los tickets asignados a tu cuenta aparecerán aquí.'
                  : 'Cuando envíes una solicitud, aparecerá aquí para que puedas seguirla.'}</p>
              </div>
            )}

            {tickets.length > 0 && (
              <>
                {ticketsLoading && <p className="refreshing-note" role="status">Actualizando lista…</p>}
                {renderTicketList(tickets, 'Tickets de NexoDesk')}
              </>
            )}
          </section>
        </div>

        <footer className="page-footer">
          <span>© {new Date().getFullYear()} NexoDesk</span>
          <span>Tu equipo de soporte, más cerca.</span>
        </footer>
      </main> : path === '/admin/users' ? currentUser?.role === 'ADMIN' ? (
        <UserManagement currentUserId={currentUser?.id ?? ''} onBack={() => navigateTo('/')} />
      ) : (
        <main className="page-content detail-page">
          <section className="panel detail-state detail-state--message" role="alert">
            <h1>Acceso restringido</h1>
            <p>Solo una cuenta administradora puede gestionar usuarios.</p>
            <button className="secondary-button" type="button" onClick={() => navigateTo('/')}>
              Volver a solicitudes
            </button>
          </section>
        </main>
      ) : ticketCode ? (
        <TicketDetail
          key={ticketCode}
          code={ticketCode}
          onBack={() => navigateTo('/')}
          canChangeStatus={canChangeTicketStatus}
          canAssign={currentUser?.role === 'ADMIN'}
        />
      ) : (
        <main className="page-content detail-page">
          <section className="panel detail-state detail-state--message" role="status">
            <h1>Esta página no existe</h1>
            <p>La ruta solicitada no corresponde a una solicitud de NexoDesk.</p>
            <button className="secondary-button" type="button" onClick={() => navigateTo('/')}>
              Volver a solicitudes
            </button>
          </section>
        </main>
      )}
    </div>
  )
}

export default App
