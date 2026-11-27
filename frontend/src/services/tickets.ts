import { ApiError, API_BASE_URL, isRecord, readApiError, SESSION_EXPIRED_EVENT } from './api'
import { getCsrfToken } from './auth'
import {
  ticketPriorities,
  ticketStatuses,
  ticketActivityTypes,
  type CreateTicketInput,
  type Ticket,
  type TicketActivity,
  type TicketPriority,
  type TicketStatus,
  type TicketPerson,
} from '../types/ticket'

function isTicketPriority(value: unknown): value is TicketPriority {
  return typeof value === 'string' && ticketPriorities.some((priority) => priority === value)
}

function isTicketStatus(value: unknown): value is TicketStatus {
  return typeof value === 'string' && ticketStatuses.some((status) => status === value)
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === 'string'
}

function isTicketActivityType(value: unknown): value is (typeof ticketActivityTypes)[number] {
  return typeof value === 'string' && ticketActivityTypes.some((type) => type === value)
}

function isTicketPerson(value: unknown): value is TicketPerson {
  return isRecord(value) && typeof value.id === 'string' && typeof value.name === 'string'
}

function isNullableTicketPerson(value: unknown): value is TicketPerson | null {
  return value === null || isTicketPerson(value)
}

function parseTicket(value: unknown): Ticket {
  if (
    !isRecord(value) ||
    typeof value.id !== 'string' ||
    typeof value.code !== 'string' ||
    typeof value.title !== 'string' ||
    typeof value.description !== 'string' ||
    !isTicketStatus(value.status) ||
    !isTicketPriority(value.priority) ||
    !isNullableString(value.solution) ||
    typeof value.createdAt !== 'string' ||
    Number.isNaN(Date.parse(value.createdAt)) ||
    typeof value.updatedAt !== 'string' ||
    Number.isNaN(Date.parse(value.updatedAt)) ||
    !isNullableTicketPerson(value.assignedTechnician)
  ) {
    throw new ApiError('La API devolvió un ticket con un formato inesperado.')
  }

  let activities: TicketActivity[] | undefined
  if (value.activities !== undefined) {
    if (
      !Array.isArray(value.activities) ||
      !value.activities.every(
        (activity) =>
          isRecord(activity) &&
          typeof activity.id === 'string' &&
          isTicketActivityType(activity.type) &&
          (activity.fromStatus === null || isTicketStatus(activity.fromStatus)) &&
          (activity.toStatus === null || isTicketStatus(activity.toStatus)) &&
          (activity.fromPriority === null || isTicketPriority(activity.fromPriority)) &&
          (activity.toPriority === null || isTicketPriority(activity.toPriority)) &&
          isNullableString(activity.fromSolution) &&
          isNullableString(activity.toSolution) &&
          typeof activity.createdAt === 'string' &&
          !Number.isNaN(Date.parse(activity.createdAt)) &&
          isNullableTicketPerson(activity.actor) &&
          isNullableTicketPerson(activity.fromAssignee) &&
          isNullableTicketPerson(activity.toAssignee),
      )
    ) {
      throw new ApiError('La API devolvió un historial con un formato inesperado.')
    }
    activities = value.activities.map((activity) => ({
      id: activity.id,
      type: activity.type as TicketActivity['type'],
      fromStatus: activity.fromStatus as TicketStatus | null,
      toStatus: activity.toStatus as TicketStatus | null,
      fromPriority: activity.fromPriority as TicketPriority | null,
      toPriority: activity.toPriority as TicketPriority | null,
      fromSolution: activity.fromSolution as string | null,
      toSolution: activity.toSolution as string | null,
      createdAt: activity.createdAt as string,
      actor: activity.actor as TicketPerson | null,
      fromAssignee: activity.fromAssignee as TicketPerson | null,
      toAssignee: activity.toAssignee as TicketPerson | null,
    }))
  }

  return {
    id: value.id,
    code: value.code,
    title: value.title,
    description: value.description,
    status: value.status,
    priority: value.priority,
    solution: value.solution as string | null,
    createdAt: value.createdAt,
    updatedAt: value.updatedAt,
    assignedTechnician: value.assignedTechnician as TicketPerson | null,
    ...(activities ? { activities } : {}),
  }
}

async function assertResponse(response: Response): Promise<void> {
  if (response.status === 401 && typeof window !== 'undefined') {
    window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT))
  }
  if (!response.ok) throw await readApiError(response)
}

async function getTicketList(path: string, signal?: AbortSignal): Promise<Ticket[]> {
  const response = await fetch(`${API_BASE_URL}${path}`, { credentials: 'include', signal })
  await assertResponse(response)

  let payload: unknown
  try {
    payload = await response.json()
  } catch {
    throw new ApiError('La API devolvió una respuesta JSON inválida.')
  }

  if (!Array.isArray(payload)) {
    throw new ApiError('La API devolvió una lista de tickets con un formato inesperado.')
  }

  return payload.map(parseTicket)
}

export async function getTickets(signal?: AbortSignal): Promise<Ticket[]> {
  return getTicketList('/api/tickets', signal)
}

export async function getUnassignedTickets(signal?: AbortSignal): Promise<Ticket[]> {
  return getTicketList('/api/tickets/unassigned', signal)
}

export async function getTicketByCode(code: string, signal?: AbortSignal): Promise<Ticket> {
  const response = await fetch(`${API_BASE_URL}/api/tickets/${encodeURIComponent(code)}`, {
    credentials: 'include',
    signal,
  })
  await assertResponse(response)

  let payload: unknown
  try {
    payload = await response.json()
  } catch {
    throw new ApiError('La API devolvió una respuesta JSON inválida.')
  }

  return parseTicket(payload)
}

export async function createTicket(
  input: CreateTicketInput,
  signal?: AbortSignal,
): Promise<Ticket> {
  const response = await fetch(`${API_BASE_URL}/api/tickets`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': getCsrfToken() },
    body: JSON.stringify(input),
    signal,
  })
  await assertResponse(response)

  let payload: unknown
  try {
    payload = await response.json()
  } catch {
    throw new ApiError('La API devolvió una respuesta JSON inválida.')
  }

  return parseTicket(payload)
}

export async function changeTicketStatus(
  code: string,
  status: TicketStatus,
  signal?: AbortSignal,
): Promise<Ticket> {
  const response = await fetch(`${API_BASE_URL}/api/tickets/${encodeURIComponent(code)}/status`, {
    method: 'PATCH',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': getCsrfToken() },
    body: JSON.stringify({ status }),
    signal,
  })
  await assertResponse(response)

  let payload: unknown
  try {
    payload = await response.json()
  } catch {
    throw new ApiError('La API devolvió una respuesta JSON inválida.')
  }

  return parseTicket(payload)
}

export async function changeTicketPriority(
  code: string,
  priority: TicketPriority,
  signal?: AbortSignal,
): Promise<Ticket> {
  const response = await fetch(`${API_BASE_URL}/api/tickets/${encodeURIComponent(code)}/priority`, {
    method: 'PATCH',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': getCsrfToken() },
    body: JSON.stringify({ priority }),
    signal,
  })
  await assertResponse(response)
  let payload: unknown
  try {
    payload = await response.json()
  } catch {
    throw new ApiError('La API devolvió una respuesta JSON inválida.')
  }
  return parseTicket(payload)
}

export async function recordTicketSolution(
  code: string,
  solution: string,
  signal?: AbortSignal,
): Promise<Ticket> {
  const response = await fetch(`${API_BASE_URL}/api/tickets/${encodeURIComponent(code)}/solution`, {
    method: 'PATCH',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': getCsrfToken() },
    body: JSON.stringify({ solution }),
    signal,
  })
  await assertResponse(response)
  let payload: unknown
  try {
    payload = await response.json()
  } catch {
    throw new ApiError('La API devolvió una respuesta JSON inválida.')
  }
  return parseTicket(payload)
}

export type TechnicianWorkload = {
  id: string
  name: string
  email: string
  assignedTicketCount: number
  activeTicketCount: number
}

export async function getTechnicianWorkload(signal?: AbortSignal): Promise<TechnicianWorkload[]> {
  const response = await fetch(`${API_BASE_URL}/api/tickets/workload`, { credentials: 'include', signal })
  await assertResponse(response)
  let payload: unknown
  try {
    payload = await response.json()
  } catch {
    throw new ApiError('La API devolvió una respuesta JSON inválida.')
  }
  if (!Array.isArray(payload) || !payload.every((row) =>
    isRecord(row) && typeof row.id === 'string' && typeof row.name === 'string' &&
    typeof row.email === 'string' && Number.isInteger(row.assignedTicketCount) &&
    Number.isInteger(row.activeTicketCount),
  )) {
    throw new ApiError('La API devolvió la carga de trabajo con un formato inesperado.')
  }
  return payload as TechnicianWorkload[]
}

export async function assignTicket(
  code: string,
  technicianId: string | null,
  signal?: AbortSignal,
): Promise<Ticket> {
  const response = await fetch(`${API_BASE_URL}/api/tickets/${encodeURIComponent(code)}/assignment`, {
    method: 'PATCH',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': getCsrfToken() },
    body: JSON.stringify({ technicianId }),
    signal,
  })
  await assertResponse(response)

  let payload: unknown
  try {
    payload = await response.json()
  } catch {
    throw new ApiError('La API devolvió una respuesta JSON inválida.')
  }

  return parseTicket(payload)
}
