import { Fragment, useEffect, useRef, useState, type FormEvent } from 'react'
import { getConnectionErrorMessage } from '../services/api'
import { createUser, getUserActivity, getUsers, updateUser, type ManagedUser, type ManagedUserActivity } from '../services/users'
import type { UserRole } from '../types/auth'

type UserManagementProps = {
  onBack: () => void
  currentUserId: string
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
  if (activity.type === 'PROFILE_UPDATED') {
    const changes = [
      activity.toName !== null ? `nombre de «${activity.fromName ?? '—'}» a «${activity.toName}»` : '',
      activity.toEmail !== null ? `correo de ${activity.fromEmail ?? '—'} a ${activity.toEmail}` : '',
    ].filter(Boolean)
    return changes.length > 0 ? `Datos actualizados: ${changes.join('; ')}.` : 'Datos de la cuenta actualizados.'
  }
  if (activity.type === 'PASSWORD_RESET') {
    return activity.actor
      ? 'Contraseña restablecida por un administrador; sesiones revocadas.'
      : 'Contraseña restablecida desde la recuperación local (CLI); sesiones revocadas.'
  }
  return activity.type === 'ACTIVATED' ? 'Cuenta activada.' : 'Cuenta desactivada.'
}

function UserManagement({ onBack, currentUserId }: UserManagementProps) {
  const [users, setUsers] = useState<ManagedUser[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [reloadNumber, setReloadNumber] = useState(0)
  const [createPanelOpen, setCreatePanelOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [roleFilter, setRoleFilter] = useState<UserRole | 'ALL'>('ALL')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [role, setRole] = useState<UserRole>('REQUESTER')
  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError] = useState('')
  const [formSuccess, setFormSuccess] = useState('')
  const [roleDrafts, setRoleDrafts] = useState<Record<string, UserRole>>({})
  const [busyUserId, setBusyUserId] = useState<string | null>(null)
  const [editingUserId, setEditingUserId] = useState<string | null>(null)
  const [basicDraft, setBasicDraft] = useState({ name: '', email: '' })
  const [resettingUserId, setResettingUserId] = useState<string | null>(null)
  const [actionError, setActionError] = useState('')
  const [actionSuccess, setActionSuccess] = useState('')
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

  function forgetActivity(userId: string) {
    setActivities((current) => {
      if (!(userId in current)) return current
      const next = { ...current }
      delete next[userId]
      return next
    })
    if (expandedUserId === userId) setExpandedUserId(null)
  }

  async function toggleActive(user: ManagedUser) {
    if (user.id === currentUserId && user.isActive) {
      setActionError('No puedes desactivar tu propia cuenta. Pídele a otro administrador que lo haga.')
      setActionSuccess('')
      return
    }
    if (busyUserId) return
    setBusyUserId(user.id)
    setLoading(true)
    setLoadError('')
    try {
      await updateUser(user.id, { isActive: !user.isActive })
      if (!mountedRef.current) return
      forgetActivity(user.id)
      setReloadNumber((current) => current + 1)
    } catch (error: unknown) {
      if (mountedRef.current) setLoadError(getConnectionErrorMessage(error))
    } finally {
      if (mountedRef.current) setBusyUserId(null)
    }
  }

  async function saveBasicData(event: FormEvent<HTMLFormElement>, user: ManagedUser) {
    event.preventDefault()
    if (busyUserId) return
    setBusyUserId(user.id)
    setActionError('')
    setActionSuccess('')
    try {
      const updated = await updateUser(user.id, {
        name: basicDraft.name.trim(),
        email: basicDraft.email.trim(),
        role: roleDrafts[user.id] ?? user.role,
      })
      if (!mountedRef.current) return
      forgetActivity(user.id)
      setEditingUserId(null)
      setActionSuccess(`Datos de ${updated.name} actualizados.`)
      setLoading(true)
      setReloadNumber((current) => current + 1)
    } catch (error: unknown) {
      if (mountedRef.current) setActionError(getConnectionErrorMessage(error))
    } finally {
      if (mountedRef.current) setBusyUserId(null)
    }
  }

  function confirmMockPasswordReset(user: ManagedUser) {
    setActionError('')
    setResettingUserId(null)
    setActionSuccess(`Simulación completada para ${user.name}. No se modificó la contraseña ni se cerraron sesiones.`)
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

  const filteredUsers = users.filter((user) => {
    const query = searchQuery.trim().toLocaleLowerCase('es')
    const matchesQuery = query.length === 0 ||
      user.name.toLocaleLowerCase('es').includes(query) ||
      user.email.toLocaleLowerCase('es').includes(query)
    return matchesQuery && (roleFilter === 'ALL' || user.role === roleFilter)
  })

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

      <section className="panel admin-users-panel" aria-labelledby="users-title">
        <div className="panel-heading admin-users-heading">
          <div className="heading-icon heading-icon--blue" aria-hidden="true">♙</div>
          <div className="tickets-heading-copy">
            <p className="section-kicker">Directorio</p>
            <h2 id="users-title">Usuarios <span className="admin-user-count">{users.length}</span></h2>
          </div>
          <div className="admin-directory-actions">
            <button
              className="primary-button admin-add-user-button"
              type="button"
              aria-expanded={createPanelOpen}
              aria-controls="create-user-panel"
              onClick={() => {
                setCreatePanelOpen((open) => !open)
                setFormError('')
                setFormSuccess('')
              }}
            >
              <span aria-hidden="true">＋</span> {createPanelOpen ? 'Cerrar' : 'Crear usuario'}
            </button>
            <button className="refresh-button" type="button" aria-label="Actualizar directorio" disabled={loading} onClick={() => {
              setLoading(true)
              setLoadError('')
              setReloadNumber((current) => current + 1)
            }}>
              <span aria-hidden="true">↻</span><span className="refresh-button-label">Actualizar</span>
            </button>
          </div>
        </div>

        <section className="admin-create-panel" id="create-user-panel" aria-labelledby="create-user-title" hidden={!createPanelOpen}>
            <div className="admin-create-heading">
              <div>
                <p className="section-kicker">Nueva cuenta</p>
                <h3 id="create-user-title">Crear usuario</h3>
              </div>
              <button className="text-button" type="button" onClick={() => setCreatePanelOpen(false)}>Cancelar</button>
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

        {actionError && <p className="form-message form-message--error" role="alert">{actionError}</p>}
        {actionSuccess && <p className="form-message form-message--success" role="status">{actionSuccess}</p>}
        {loadError && <p className="form-message form-message--error" role="alert">{loadError}</p>}
        {loading && users.length === 0 && <p className="admin-list-state" role="status">Cargando usuarios…</p>}
        {!loading && !loadError && users.length === 0 && <p className="admin-list-state">No hay usuarios registrados.</p>}
        {users.length > 0 && (
          <>
            <div className="admin-directory-filters">
              <label className="admin-search-field">
                <span aria-hidden="true">⌕</span>
                <span className="sr-only">Buscar usuarios por nombre o correo</span>
                <input type="search" value={searchQuery} placeholder="Buscar usuarios…" onChange={(event) => setSearchQuery(event.target.value)} />
              </label>
              <label className="admin-filter-field">
                <span className="sr-only">Filtrar por rol</span>
                <select value={roleFilter} onChange={(event) => setRoleFilter(event.target.value as UserRole | 'ALL')}>
                  <option value="ALL">Todos los roles</option>
                  {roles.map((value) => <option key={value} value={value}>{roleLabels[value]}</option>)}
                </select>
              </label>
              <span className="admin-filter-count" aria-live="polite">{filteredUsers.length} {filteredUsers.length === 1 ? 'usuario' : 'usuarios'}</span>
            </div>
            <div className="admin-table-scroll">
              <table className="admin-users-table">
                <thead>
                  <tr>
                    <th scope="col">Nombre</th>
                    <th scope="col">Correo</th>
                    <th scope="col">Rol</th>
                    <th scope="col">Estado</th>
                    <th scope="col">Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredUsers.map((user) => {
                    const hasDetails = editingUserId === user.id || resettingUserId === user.id || expandedUserId === user.id
                    return (
                      <Fragment key={user.id}>
                        <tr>
                          <td className="admin-table-name">{user.name}{user.id === currentUserId && <span className="admin-self-badge">Tu cuenta</span>}</td>
                          <td className="admin-table-email">{user.email}</td>
                          <td><span className={`admin-role-badge admin-role-badge--${user.role.toLowerCase()}`}>{roleLabels[user.role]}</span></td>
                          <td><span className={`user-state-badge${user.isActive ? ' user-state-badge--active' : ''}`}>{user.isActive ? 'Activa' : 'Inactiva'}</span></td>
                          <td>
                            <div className="admin-table-actions">
                              <button className={`admin-icon-button${user.isActive ? ' admin-icon-button--danger' : ' admin-icon-button--success'}`} type="button" aria-label={user.id === currentUserId && user.isActive ? `Desactivar a ${user.name} bloqueado: es tu propia cuenta` : `${user.isActive ? 'Desactivar' : 'Activar'} a ${user.name}`} title={user.id === currentUserId ? 'No puedes desactivar tu propia cuenta' : user.isActive ? 'Desactivar usuario' : 'Activar usuario'} disabled={Boolean(busyUserId) || (user.id === currentUserId && user.isActive)} onClick={() => void toggleActive(user)}>
                                <span aria-hidden="true">{user.isActive ? '⊘' : '✓'}</span>
                              </button>
                              <button className="admin-icon-button" type="button" aria-label={`${editingUserId === user.id ? 'Cerrar edición de' : 'Editar'} ${user.name}`} title="Editar usuario" aria-expanded={editingUserId === user.id} onClick={() => {
                                setActionError('')
                                setEditingUserId(editingUserId === user.id ? null : user.id)
                                setBasicDraft({ name: user.name, email: user.email })
                                setRoleDrafts((current) => ({ ...current, [user.id]: user.role }))
                              }}>
                                <span aria-hidden="true">✎</span>
                              </button>
                              <button className="admin-icon-button" type="button" aria-label={`${resettingUserId === user.id ? 'Cerrar confirmación de reseteo de contraseña para' : 'Forzar reseteo de contraseña para'} ${user.name}`} title="Forzar reseteo de contraseña" aria-expanded={resettingUserId === user.id} onClick={() => {
                                setActionError('')
                                setResettingUserId(resettingUserId === user.id ? null : user.id)
                              }}>
                                <span aria-hidden="true">↻</span>
                              </button>
                              <button className="admin-icon-button" type="button" aria-label={`${expandedUserId === user.id ? 'Ocultar historial de' : 'Ver historial de'} ${user.name}`} title="Historial de actividad" aria-expanded={expandedUserId === user.id} onClick={() => void toggleActivity(user.id)}>
                                <span aria-hidden="true">◷</span>
                              </button>
                            </div>
                          </td>
                        </tr>
                        {hasDetails && (
                          <tr className="admin-table-detail-row">
                            <td colSpan={5}>
                              <div className="admin-table-detail">
                                {editingUserId === user.id && (
                                  <form className="admin-user-form admin-user-edit-form" onSubmit={(event) => void saveBasicData(event, user)}>
                                    <div className="field-group">
                                      <label htmlFor={`edit-user-name-${user.id}`}>Nombre</label>
                                      <input id={`edit-user-name-${user.id}`} autoComplete="name" maxLength={120} required value={basicDraft.name} onChange={(event) => setBasicDraft((current) => ({ ...current, name: event.target.value }))} />
                                    </div>
                                    <div className="field-group">
                                      <label htmlFor={`edit-user-email-${user.id}`}>Correo</label>
                                      <input id={`edit-user-email-${user.id}`} type="email" autoComplete="email" maxLength={320} required value={basicDraft.email} onChange={(event) => setBasicDraft((current) => ({ ...current, email: event.target.value }))} />
                                    </div>
                                    <div className="field-group">
                                      <label htmlFor={`edit-user-role-${user.id}`}>Rol</label>
                                      <select id={`edit-user-role-${user.id}`} value={roleDrafts[user.id] ?? user.role} onChange={(event) => {
                                        const selectedRole = roles.find((candidate) => candidate === event.target.value)
                                        if (selectedRole) setRoleDrafts((current) => ({ ...current, [user.id]: selectedRole }))
                                      }}>
                                        {roles.map((value) => <option key={value} value={value}>{roleLabels[value]}</option>)}
                                      </select>
                                    </div>
                                    <button className="secondary-button admin-small-button" type="submit" disabled={Boolean(busyUserId)}>
                                      {busyUserId === user.id ? 'Guardando…' : 'Guardar cambios'}
                                    </button>
                                  </form>
                                )}
                                {resettingUserId === user.id && (
                                  <section className="admin-mock-reset-confirmation" role="group" aria-labelledby={`mock-reset-title-${user.id}`} aria-describedby={`mock-reset-description-${user.id}`}>
                                    <div>
                                      <p className="section-kicker">Confirmación temporal</p>
                                      <h3 id={`mock-reset-title-${user.id}`}>Forzar reseteo de contraseña</h3>
                                      <p id={`mock-reset-description-${user.id}`}>Esta acción es una simulación. No cambiará la contraseña ni cerrará las sesiones de {user.name}.</p>
                                    </div>
                                    <div className="admin-mock-reset-actions">
                                      <button className="text-button" type="button" onClick={() => setResettingUserId(null)}>Cancelar</button>
                                      <button className="primary-button" type="button" onClick={() => confirmMockPasswordReset(user)}>Confirmar simulación</button>
                                    </div>
                                  </section>
                                )}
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
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    )
                  })}
                  {filteredUsers.length === 0 && (
                    <tr><td className="admin-table-empty" colSpan={5}>{users.length === 0 ? 'No hay usuarios registrados.' : 'No hay usuarios que coincidan con la búsqueda.'}</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </main>
  )
}

export default UserManagement
