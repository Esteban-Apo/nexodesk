import { useEffect, useRef, useState, type FormEvent } from 'react'
import { getConnectionErrorMessage } from '../services/api'
import { createUser, getUserActivity, getUsers, updateUser, type ManagedUser, type ManagedUserActivity } from '../services/users'
import type { UserRole } from '../types/auth'

type UserManagementProps = {
  onBack: () => void
}

const roles: readonly UserRole[] = ['REQUESTER', 'TECHNICIAN', 'ADMIN']
const roleLabels: Record<UserRole, string> = {
  REQUESTER: 'Solicitante',
  TECHNICIAN: 'Técnico',
  ADMIN: 'Administrador',
}
const dateFormatter = new Intl.DateTimeFormat('es', { dateStyle: 'medium', timeStyle: 'short' })

function describeActivity(activity: ManagedUserActivity): string {
  if (activity.type === 'CREATED') {
    return `Cuenta creada${activity.toRole ? ` como ${roleLabels[activity.toRole]}` : ''}.`
  }
  if (activity.type === 'ROLE_CHANGED') {
    return `Rol cambiado de ${activity.fromRole ? roleLabels[activity.fromRole] : '—'} a ${activity.toRole ? roleLabels[activity.toRole] : '—'}.`
  }
  return activity.type === 'ACTIVATED' ? 'Cuenta activada.' : 'Cuenta desactivada.'
}

function UserManagement({ onBack }: UserManagementProps) {
  const [users, setUsers] = useState<ManagedUser[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [reloadNumber, setReloadNumber] = useState(0)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [role, setRole] = useState<UserRole>('REQUESTER')
  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError] = useState('')
  const [formSuccess, setFormSuccess] = useState('')
  const [roleDrafts, setRoleDrafts] = useState<Record<string, UserRole>>({})
  const [busyUserId, setBusyUserId] = useState<string | null>(null)
  const [expandedUserId, setExpandedUserId] = useState<string | null>(null)
  const [activities, setActivities] = useState<Record<string, ManagedUserActivity[]>>({})
  const [activityLoading, setActivityLoading] = useState(false)
  const [activityError, setActivityError] = useState('')
  const mountedRef = useRef(true)
  const listControllerRef = useRef<AbortController | null>(null)
  const activityControllerRef = useRef<AbortController | null>(null)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      listControllerRef.current?.abort()
      activityControllerRef.current?.abort()
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    listControllerRef.current?.abort()
    listControllerRef.current = controller
    void getUsers({}, controller.signal)
      .then((result) => {
        if (controller.signal.aborted || !mountedRef.current) return
        setUsers(result)
        setRoleDrafts(Object.fromEntries(result.map((user) => [user.id, user.role])))
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted && mountedRef.current) setLoadError(getConnectionErrorMessage(error))
      })
      .finally(() => {
        if (!controller.signal.aborted && mountedRef.current) setLoading(false)
        if (listControllerRef.current === controller) listControllerRef.current = null
      })
    return () => controller.abort()
  }, [reloadNumber])

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting) return
    setSubmitting(true)
    setFormError('')
    setFormSuccess('')
    try {
      const user = await createUser({ name: name.trim(), email: email.trim(), password, role })
      if (!mountedRef.current) return
      setName('')
      setEmail('')
      setPassword('')
      setRole('REQUESTER')
      setFormSuccess(`Se creó la cuenta de ${user.name}.`)
      setLoading(true)
      setLoadError('')
      setReloadNumber((current) => current + 1)
    } catch (error: unknown) {
      if (mountedRef.current) setFormError(getConnectionErrorMessage(error))
    } finally {
      if (mountedRef.current) setSubmitting(false)
    }
  }

  async function saveRole(user: ManagedUser) {
    const nextRole = roleDrafts[user.id] ?? user.role
    if (nextRole === user.role || busyUserId) return
    setBusyUserId(user.id)
    setLoading(true)
    setLoadError('')
    try {
      await updateUser(user.id, { role: nextRole })
      if (mountedRef.current) setReloadNumber((current) => current + 1)
    } catch (error: unknown) {
      if (mountedRef.current) setLoadError(getConnectionErrorMessage(error))
    } finally {
      if (mountedRef.current) setBusyUserId(null)
    }
  }

  async function toggleActive(user: ManagedUser) {
    if (busyUserId) return
    setBusyUserId(user.id)
    setLoading(true)
    setLoadError('')
    try {
      await updateUser(user.id, { isActive: !user.isActive })
      if (mountedRef.current) setReloadNumber((current) => current + 1)
    } catch (error: unknown) {
      if (mountedRef.current) setLoadError(getConnectionErrorMessage(error))
    } finally {
      if (mountedRef.current) setBusyUserId(null)
    }
  }

  async function toggleActivity(userId: string) {
    if (expandedUserId === userId) {
      setExpandedUserId(null)
      activityControllerRef.current?.abort()
      return
    }
    setExpandedUserId(userId)
    setActivityError('')
    if (activities[userId]) return

    activityControllerRef.current?.abort()
    const controller = new AbortController()
    activityControllerRef.current = controller
    setActivityLoading(true)
    try {
      const result = await getUserActivity(userId, controller.signal)
      if (!controller.signal.aborted && mountedRef.current) {
        setActivities((current) => ({ ...current, [userId]: result }))
      }
    } catch (error: unknown) {
      if (!controller.signal.aborted && mountedRef.current) setActivityError(getConnectionErrorMessage(error))
    } finally {
      if (!controller.signal.aborted && mountedRef.current) setActivityLoading(false)
      if (activityControllerRef.current === controller) activityControllerRef.current = null
    }
  }

  return (
    <main className="page-content admin-page">
      <button className="back-button" type="button" onClick={onBack}>
        <span aria-hidden="true">←</span> Volver a solicitudes
      </button>

      <section className="page-intro" aria-labelledby="admin-page-title">
        <p className="eyebrow"><span className="eyebrow-line" /> Administración</p>
        <h1 id="admin-page-title">Gestión de usuarios</h1>
        <p className="page-description">Administra el acceso, los roles y el estado de las cuentas de NexoDesk.</p>
      </section>

      <section className="panel admin-create-panel" aria-labelledby="create-user-title">
        <div className="panel-heading">
          <div className="heading-icon heading-icon--violet" aria-hidden="true">＋</div>
          <div>
            <p className="section-kicker">Nueva cuenta</p>
            <h2 id="create-user-title">Crear usuario</h2>
          </div>
        </div>
        <form className="admin-user-form" onSubmit={(event) => void handleCreate(event)}>
          <div className="field-group">
            <label htmlFor="new-user-name">Nombre</label>
            <input id="new-user-name" autoComplete="name" maxLength={120} required value={name} onChange={(event) => setName(event.target.value)} />
          </div>
          <div className="field-group">
            <label htmlFor="new-user-email">Correo</label>
            <input id="new-user-email" type="email" autoComplete="email" maxLength={320} required value={email} onChange={(event) => setEmail(event.target.value)} />
          </div>
          <div className="field-group">
            <label htmlFor="new-user-password">Contraseña inicial</label>
            <input id="new-user-password" type="password" autoComplete="new-password" minLength={12} required value={password} onChange={(event) => setPassword(event.target.value)} />
            <span className="field-hint">Mínimo 12 caracteres. No se mostrará de nuevo después de crear la cuenta.</span>
          </div>
          <div className="field-group">
            <label htmlFor="new-user-role">Rol</label>
            <select id="new-user-role" value={role} onChange={(event) => {
              const selectedRole = roles.find((candidate) => candidate === event.target.value)
              if (selectedRole) setRole(selectedRole)
            }}>
              {roles.map((value) => <option key={value} value={value}>{roleLabels[value]}</option>)}
            </select>
          </div>
          {formError && <p className="form-message form-message--error" role="alert">{formError}</p>}
          {formSuccess && <p className="form-message form-message--success" role="status">{formSuccess}</p>}
          <button className="primary-button admin-create-button" type="submit" disabled={submitting}>
            {submitting ? 'Creando cuenta…' : 'Crear cuenta'}
          </button>
        </form>
      </section>

      <section className="panel admin-users-panel" aria-labelledby="users-title">
        <div className="panel-heading admin-users-heading">
          <div className="heading-icon heading-icon--blue" aria-hidden="true">♙</div>
          <div className="tickets-heading-copy">
            <p className="section-kicker">Directorio</p>
            <h2 id="users-title">Usuarios</h2>
          </div>
          <button className="refresh-button" type="button" disabled={loading} onClick={() => {
            setLoading(true)
            setLoadError('')
            setReloadNumber((current) => current + 1)
          }}>
            <span aria-hidden="true">↻</span><span className="refresh-button-label">Actualizar</span>
          </button>
        </div>

        {loadError && <p className="form-message form-message--error" role="alert">{loadError}</p>}
        {loading && users.length === 0 && <p className="admin-list-state" role="status">Cargando usuarios…</p>}
        {!loading && !loadError && users.length === 0 && <p className="admin-list-state">No hay usuarios registrados.</p>}
        {users.length > 0 && (
          <ul className="admin-user-list" aria-label="Usuarios de NexoDesk">
            {users.map((user) => (
              <li className="admin-user-item" key={user.id}>
                <div className="admin-user-summary">
                  <div className="admin-user-identity">
                    <strong>{user.name}</strong>
                    <span>{user.email}</span>
                    <span className={`user-state-badge${user.isActive ? ' user-state-badge--active' : ''}`}>
                      {user.isActive ? 'Activa' : 'Inactiva'}
                    </span>
                  </div>
                  <div className="admin-user-controls">
                    <div className="field-group admin-role-control">
                      <label htmlFor={`user-role-${user.id}`}>Rol</label>
                      <select
                        id={`user-role-${user.id}`}
                        value={roleDrafts[user.id] ?? user.role}
                        disabled={Boolean(busyUserId)}
                        onChange={(event) => {
                          const selectedRole = roles.find((candidate) => candidate === event.target.value)
                          if (selectedRole) setRoleDrafts((current) => ({ ...current, [user.id]: selectedRole }))
                        }}
                      >
                        {roles.map((value) => <option key={value} value={value}>{roleLabels[value]}</option>)}
                      </select>
                    </div>
                    <button className="secondary-button admin-small-button" type="button" disabled={Boolean(busyUserId) || (roleDrafts[user.id] ?? user.role) === user.role} onClick={() => void saveRole(user)}>
                      {busyUserId === user.id ? 'Guardando…' : 'Guardar rol'}
                    </button>
                    <button className={`user-toggle-button${user.isActive ? '' : ' user-toggle-button--activate'}`} type="button" disabled={Boolean(busyUserId)} onClick={() => void toggleActive(user)}>
                      {busyUserId === user.id ? 'Guardando…' : user.isActive ? 'Desactivar' : 'Activar'}
                    </button>
                    <button className="text-button admin-history-button" type="button" aria-expanded={expandedUserId === user.id} onClick={() => void toggleActivity(user.id)}>
                      {expandedUserId === user.id ? 'Ocultar historial' : 'Historial'}
                    </button>
                  </div>
                </div>
                {expandedUserId === user.id && (
                  <div className="admin-user-history" aria-label={`Historial de ${user.name}`}>
                    {activityLoading && !activities[user.id] && <p role="status">Cargando historial…</p>}
                    {activityError && <p className="history-error" role="alert">{activityError}</p>}
                    {!activityLoading && !activityError && activities[user.id]?.length === 0 && <p>Sin actividad administrativa registrada.</p>}
                    {activities[user.id] && activities[user.id].length > 0 && (
                      <ol>
                        {activities[user.id].map((activity) => (
                          <li key={activity.id}>
                            <span>{describeActivity(activity)}</span>
                            <small>
                              {activity.actor ? `Por ${activity.actor.name} · ` : ''}
                              {dateFormatter.format(new Date(activity.createdAt))}
                            </small>
                          </li>
                        ))}
                      </ol>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  )
}

export default UserManagement
