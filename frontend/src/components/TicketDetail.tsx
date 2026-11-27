import { useEffect, useState } from 'react'
import { ApiError, getConnectionErrorMessage } from '../services/api'
import { getUsers, type ManagedUser } from '../services/users'
import {
  assignTicket,
  changeTicketPriority,
  changeTicketStatus,
  getTicketByCode,
  recordTicketSolution,
} from '../services/tickets'
import {
  priorityLabels,
  statusLabels,
  ticketPriorities,
  type Ticket,
  type TicketPriority,
  type TicketStatus,
} from '../types/ticket'

type DetailState =
  | { status: 'loading' }
  | { status: 'loaded'; ticket: Ticket }
  | { status: 'not-found' }
  | { status: 'error'; message: string }

type TicketDetailProps = {
  code: string
  onBack: () => void
  canChangeStatus: boolean
  canAssign: boolean
}

const dateFormatter = new Intl.DateTimeFormat('es', {
  dateStyle: 'medium',
  timeStyle: 'short',
})
const nextStatuses: Record<TicketStatus, readonly TicketStatus[]> = {
  OPEN: ['IN_PROGRESS'],
  IN_PROGRESS: ['OPEN', 'RESOLVED'],
  RESOLVED: ['IN_PROGRESS'],
  CLOSED: [],
}

function transitionLabel(status: TicketStatus): string {
  return status === 'IN_PROGRESS' ? 'En progreso' : statusLabels[status].toLowerCase()
}

function TicketDetail({ code, onBack, canChangeStatus, canAssign }: TicketDetailProps) {
  const [state, setState] = useState<DetailState>({ status: 'loading' })
  const [retryNumber, setRetryNumber] = useState(0)
  const [savingStatus, setSavingStatus] = useState(false)
  const [statusError, setStatusError] = useState('')
  const [technicians, setTechnicians] = useState<ManagedUser[]>([])
  const [selectedTechnicianId, setSelectedTechnicianId] = useState('')
  const [savingAssignment, setSavingAssignment] = useState(false)
  const [assignmentError, setAssignmentError] = useState('')
  const [selectedPriority, setSelectedPriority] = useState<TicketPriority>('MEDIUM')
  const [savingPriority, setSavingPriority] = useState(false)
  const [priorityError, setPriorityError] = useState('')
  const [solutionDraft, setSolutionDraft] = useState('')
  const [savingSolution, setSavingSolution] = useState(false)
  const [solutionError, setSolutionError] = useState('')

  useEffect(() => {
    const controller = new AbortController()

    void getTicketByCode(code, controller.signal)
      .then((ticket) => {
        if (!controller.signal.aborted) {
          setSelectedTechnicianId(ticket.assignedTechnician?.id ?? '')
          setSelectedPriority(ticket.priority)
          setSolutionDraft(ticket.solution ?? '')
          setState({ status: 'loaded', ticket })
        }
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        if (error instanceof ApiError && error.status === 404) {
          setState({ status: 'not-found' })
          return
        }
        setState({ status: 'error', message: getConnectionErrorMessage(error) })
      })

    return () => controller.abort()
  }, [code, retryNumber])

  useEffect(() => {
    if (!canAssign) return
    const controller = new AbortController()
    void getUsers({ role: 'TECHNICIAN', active: true }, controller.signal)
      .then((users) => {
        if (!controller.signal.aborted) setTechnicians(users)
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setAssignmentError(getConnectionErrorMessage(error))
      })
    return () => controller.abort()
  }, [canAssign])

  async function updateStatus(status: TicketStatus) {
    if (!canChangeStatus || state.status !== 'loaded' || savingStatus) return
    setSavingStatus(true)
    setStatusError('')
    try {
      const ticket = await changeTicketStatus(code, status)
      setState({ status: 'loaded', ticket })
    } catch (error: unknown) {
      setStatusError(getConnectionErrorMessage(error))
    } finally {
      setSavingStatus(false)
    }
  }

  async function updateAssignment() {
    if (!canAssign || state.status !== 'loaded' || savingAssignment) return
    setSavingAssignment(true)
    setAssignmentError('')
    try {
      const ticket = await assignTicket(code, selectedTechnicianId || null)
      setState({ status: 'loaded', ticket })
      setSelectedTechnicianId(ticket.assignedTechnician?.id ?? '')
    } catch (error: unknown) {
      setAssignmentError(getConnectionErrorMessage(error))
    } finally {
      setSavingAssignment(false)
    }
  }

  async function updatePriority() {
    if (!canChangeStatus || state.status !== 'loaded' || savingPriority) return
    setSavingPriority(true)
    setPriorityError('')
    try {
      const ticket = await changeTicketPriority(code, selectedPriority)
      setState({ status: 'loaded', ticket })
    } catch (error: unknown) {
      setPriorityError(getConnectionErrorMessage(error))
    } finally {
      setSavingPriority(false)
    }
  }

  async function updateSolution() {
    if (!canChangeStatus || state.status !== 'loaded' || savingSolution || !solutionDraft.trim()) return
    setSavingSolution(true)
    setSolutionError('')
    try {
      const ticket = await recordTicketSolution(code, solutionDraft.trim())
      setState({ status: 'loaded', ticket })
    } catch (error: unknown) {
      setSolutionError(getConnectionErrorMessage(error))
    } finally {
      setSavingSolution(false)
    }
  }

  return (
    <main className="page-content detail-page">
      <button className="back-button" type="button" onClick={onBack}>
        <span aria-hidden="true">←</span> Volver a solicitudes
      </button>

      {state.status === 'loading' && (
        <section className="panel detail-state" role="status" aria-live="polite">
          <span className="spinner" aria-hidden="true" />
          <p>Cargando ticket {code}…</p>
        </section>
      )}

      {state.status === 'not-found' && (
        <section className="panel detail-state detail-state--message" role="status">
          <span className="state-symbol" aria-hidden="true">?</span>
          <h1>No encontramos este ticket</h1>
          <p>El código <strong>{code}</strong> no corresponde a una solicitud registrada.</p>
          <button className="secondary-button" type="button" onClick={onBack}>
            Volver a solicitudes
          </button>
        </section>
      )}

      {state.status === 'error' && (
        <section className="panel detail-state detail-state--message" role="alert">
          <span className="state-symbol" aria-hidden="true">!</span>
          <h1>No se pudo cargar el ticket</h1>
          <p>{state.message}</p>
          <div className="detail-state-actions">
            <button
              className="secondary-button"
              type="button"
              onClick={() => {
                setState({ status: 'loading' })
                setRetryNumber((current) => current + 1)
              }}
            >
              Intentar de nuevo
            </button>
            <button className="text-button" type="button" onClick={onBack}>
              Volver a solicitudes
            </button>
          </div>
        </section>
      )}

      {state.status === 'loaded' && (
        <>
          <section className="panel detail-summary" aria-labelledby="ticket-title">
            <div className="detail-summary-topline">
              <span className="detail-code">{state.ticket.code}</span>
              <div className="ticket-meta" aria-label="Estado y prioridad">
                <span className={`ticket-badge ticket-badge--status-${state.ticket.status.toLowerCase()}`}>
                  {statusLabels[state.ticket.status]}
                </span>
                <span className={`ticket-badge ticket-badge--priority-${state.ticket.priority.toLowerCase()}`}>
                  <span className="badge-dot" aria-hidden="true" />
                  {priorityLabels[state.ticket.priority]}
                </span>
              </div>
            </div>
            <h1 id="ticket-title">{state.ticket.title}</h1>
            <p className="detail-created">
              Creado el <time dateTime={state.ticket.createdAt}>
                {dateFormatter.format(new Date(state.ticket.createdAt))}
              </time>
            </p>
            {canChangeStatus && (
              <div className="status-actions" aria-label="Cambiar estado del ticket">
                <span className="status-actions-label">Cambiar estado</span>
                {nextStatuses[state.ticket.status].length > 0 ? (
                  nextStatuses[state.ticket.status].map((status) => (
                    <button
                      className="secondary-button status-action"
                      key={status}
                      type="button"
                      disabled={savingStatus}
                      onClick={() => void updateStatus(status)}
                    >
                      {savingStatus ? 'Actualizando…' : `Pasar a ${transitionLabel(status)}`}
                    </button>
                  ))
                ) : (
                  <span className="status-actions-note">Este ticket no admite más cambios de estado.</span>
                )}
              </div>
            )}
            {statusError && <p className="status-error" role="alert">{statusError}</p>}
            {canChangeStatus && (
              <div className="ticket-edit-controls" aria-label="Editar prioridad">
                <label className="status-actions-label" htmlFor="ticket-priority-edit">Prioridad</label>
                <select
                  id="ticket-priority-edit"
                  value={selectedPriority}
                  disabled={savingPriority}
                  onChange={(event) => {
                    const value = ticketPriorities.find((priority) => priority === event.target.value)
                    if (value) setSelectedPriority(value)
                  }}
                >
                  {ticketPriorities.map((priority) => <option key={priority} value={priority}>{priorityLabels[priority]}</option>)}
                </select>
                <button className="secondary-button status-action" type="button" disabled={savingPriority || selectedPriority === state.ticket.priority} onClick={() => void updatePriority()}>
                  {savingPriority ? 'Guardando…' : 'Guardar prioridad'}
                </button>
                {priorityError && <p className="status-error" role="alert">{priorityError}</p>}
              </div>
            )}
            {canAssign && (
              <div className="ticket-assignment" aria-label="Asignar técnico">
                <label className="status-actions-label" htmlFor="ticket-technician">Técnico asignado</label>
                <select
                  id="ticket-technician"
                  value={selectedTechnicianId}
                  disabled={savingAssignment}
                  onChange={(event) => setSelectedTechnicianId(event.target.value)}
                >
                  <option value="">Sin asignar</option>
                  {state.ticket.assignedTechnician && !technicians.some((user) => user.id === state.ticket.assignedTechnician?.id) && (
                    <option value={state.ticket.assignedTechnician.id}>{state.ticket.assignedTechnician.name} (no disponible)</option>
                  )}
                  {technicians.map((technician) => (
                    <option key={technician.id} value={technician.id}>{technician.name}</option>
                  ))}
                </select>
                <button className="secondary-button status-action" type="button" disabled={savingAssignment || selectedTechnicianId === (state.ticket.assignedTechnician?.id ?? '')} onClick={() => void updateAssignment()}>
                  {savingAssignment ? 'Guardando…' : 'Guardar asignación'}
                </button>
              </div>
            )}
            {assignmentError && <p className="status-error" role="alert">{assignmentError}</p>}
          </section>

          <div className="detail-grid">
            <section className="panel description-panel" aria-labelledby="description-title">
              <div className="detail-section-heading">
                <span className="detail-section-icon" aria-hidden="true">✳</span>
                <h2 id="description-title">Descripción de la solicitud</h2>
              </div>
              <p className="full-description">{state.ticket.description}</p>
            </section>

            <aside className="panel information-panel" aria-labelledby="information-title">
              <div className="detail-section-heading">
                <span className="detail-section-icon detail-section-icon--blue" aria-hidden="true">⌑</span>
                <h2 id="information-title">Información adicional</h2>
              </div>
              <dl className="ticket-information">
                <div>
                  <dt>Identificador</dt>
                  <dd className="ticket-id">{state.ticket.id}</dd>
                </div>
                <div>
                  <dt>Técnico asignado</dt>
                  <dd>{state.ticket.assignedTechnician?.name ?? 'Sin asignar'}</dd>
                </div>
                <div>
                  <dt>Fecha de creación</dt>
                  <dd><time dateTime={state.ticket.createdAt}>
                    {dateFormatter.format(new Date(state.ticket.createdAt))}
                  </time></dd>
                </div>
                <div>
                  <dt>Última actualización</dt>
                  <dd><time dateTime={state.ticket.updatedAt}>
                    {dateFormatter.format(new Date(state.ticket.updatedAt))}
                  </time></dd>
                </div>
              </dl>
            </aside>
          </div>

          <section className="panel solution-panel" aria-labelledby="solution-title">
            <div className="detail-section-heading">
              <span className="detail-section-icon detail-section-icon--blue" aria-hidden="true">✓</span>
              <h2 id="solution-title">Solución registrada</h2>
            </div>
            {canChangeStatus ? (
              <div className="field-group solution-editor">
                <label htmlFor="ticket-solution">Describe la solución aplicada</label>
                <textarea
                  id="ticket-solution"
                  value={solutionDraft}
                  onChange={(event) => setSolutionDraft(event.target.value)}
                  placeholder="Registra las acciones realizadas y el resultado…"
                  maxLength={10000}
                  rows={5}
                />
                <span className="field-hint">Hasta 10000 caracteres. Cada actualización queda en el historial.</span>
                {solutionError && <p className="status-error" role="alert">{solutionError}</p>}
                <button className="secondary-button status-action" type="button" disabled={savingSolution || !solutionDraft.trim() || solutionDraft.trim() === (state.ticket.solution ?? '')} onClick={() => void updateSolution()}>
                  {savingSolution ? 'Guardando…' : state.ticket.solution ? 'Actualizar solución' : 'Registrar solución'}
                </button>
              </div>
            ) : (
              <p className="solution-copy">{state.ticket.solution ?? 'Todavía no hay una solución registrada.'}</p>
            )}
          </section>

          <section className="panel activity-panel" aria-labelledby="activity-title">
            <div className="detail-section-heading">
              <span className="detail-section-icon detail-section-icon--blue" aria-hidden="true">↻</span>
              <h2 id="activity-title">Historial de actividad</h2>
            </div>
            {(state.ticket.activities ?? []).length > 0 ? (
              <ol className="activity-list">
                {(state.ticket.activities ?? []).map((activity) => (
                  <li className="activity-item" key={activity.id}>
                    <span className="activity-marker" aria-hidden="true" />
                    <div>
                      <p>
                        {activity.type === 'CREATED' && (
                          <>Solicitud creada{activity.toStatus ? <> con estado <strong>{statusLabels[activity.toStatus]}</strong></> : ''}</>
                        )}
                        {activity.type === 'STATUS_CHANGED' && activity.fromStatus && activity.toStatus && (
                          <>Estado cambiado de <strong>{statusLabels[activity.fromStatus]}</strong> a <strong>{statusLabels[activity.toStatus]}</strong></>
                        )}
                        {activity.type === 'PRIORITY_CHANGED' && activity.fromPriority && activity.toPriority && (
                          <>Prioridad cambiada de <strong>{priorityLabels[activity.fromPriority]}</strong> a <strong>{priorityLabels[activity.toPriority]}</strong></>
                        )}
                        {activity.type === 'SOLUTION_UPDATED' && (
                          <>{activity.fromSolution ? 'Solución actualizada' : 'Solución registrada'}</>
                        )}
                        {activity.type === 'ASSIGNED' && (
                          <>Ticket asignado{activity.fromAssignee ? <> de <strong>{activity.fromAssignee.name}</strong></> : ''} a <strong>{activity.toAssignee?.name ?? 'un técnico'}</strong></>
                        )}
                        {activity.type === 'UNASSIGNED' && (
                          <>Asignación retirada{activity.fromAssignee ? ` de ${activity.fromAssignee.name}` : ''}.</>
                        )}
                      </p>
                      {activity.type === 'SOLUTION_UPDATED' && activity.toSolution && (
                        <p className="activity-solution">{activity.toSolution}</p>
                      )}
                      {activity.actor && <p className="activity-actor">Por {activity.actor.name}</p>}
                      <time dateTime={activity.createdAt}>
                        {dateFormatter.format(new Date(activity.createdAt))}
                      </time>
                    </div>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="activity-empty">Todavía no hay actividad registrada para esta solicitud.</p>
            )}
          </section>
        </>
      )}
    </main>
  )
}

export default TicketDetail
