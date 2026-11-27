import { useEffect, useState } from 'react'
import { getConnectionErrorMessage } from '../services/api'
import { getTechnicianWorkload, type TechnicianWorkload as TechnicianWorkloadRow } from '../services/tickets'

type WorkloadState =
  | { status: 'loading' }
  | { status: 'loaded'; technicians: TechnicianWorkloadRow[] }
  | { status: 'error'; message: string }

function TechnicianWorkload() {
  const [state, setState] = useState<WorkloadState>({ status: 'loading' })
  const [retryNumber, setRetryNumber] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    void getTechnicianWorkload(controller.signal)
      .then((technicians) => {
        if (!controller.signal.aborted) setState({ status: 'loaded', technicians })
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setState({ status: 'error', message: getConnectionErrorMessage(error) })
      })
    return () => controller.abort()
  }, [retryNumber])

  function retry() {
    setState({ status: 'loading' })
    setRetryNumber((value) => value + 1)
  }

  return (
    <section className="panel technician-workload-panel" aria-labelledby="technician-workload-title">
      <div className="panel-heading tickets-heading">
        <div className="heading-icon heading-icon--blue" aria-hidden="true">▥</div>
        <div className="tickets-heading-copy">
          <p className="section-kicker">Distribución de trabajo</p>
          <h2 id="technician-workload-title">Carga por técnico</h2>
        </div>
        <button
          className="refresh-button"
          type="button"
          onClick={retry}
          disabled={state.status === 'loading'}
          aria-label="Actualizar carga de trabajo"
        >
          <span aria-hidden="true">↻</span>
          <span className="refresh-button-label">Actualizar</span>
        </button>
      </div>

      {state.status === 'loading' && (
        <div className="list-state" role="status"><span className="spinner" aria-hidden="true" /><p>Cargando carga de trabajo…</p></div>
      )}
      {state.status === 'error' && (
        <div className="list-state list-state--error" role="alert">
          <p>{state.message}</p>
          <button className="secondary-button" type="button" onClick={retry}>Intentar de nuevo</button>
        </div>
      )}
      {state.status === 'loaded' && (state.technicians.length ? (
        <div className="technician-workload-list">
          {state.technicians.map((technician) => (
            <article className="technician-workload-row" key={technician.id}>
              <div className="technician-workload-person">
                <strong>{technician.name}</strong>
                <span>{technician.email}</span>
              </div>
              <div className="technician-workload-counts" aria-label={`${technician.activeTicketCount} activos de ${technician.assignedTicketCount} asignados`}>
                <span><strong>{technician.activeTicketCount}</strong> activos</span>
                <span><strong>{technician.assignedTicketCount}</strong> asignados</span>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <p className="activity-empty">No hay técnicos activos registrados.</p>
      ))}
    </section>
  )
}

export default TechnicianWorkload
