export const ticketPriorities = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'] as const
export type TicketPriority = (typeof ticketPriorities)[number]

export const ticketStatuses = ['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'] as const
export type TicketStatus = (typeof ticketStatuses)[number]

export type TicketPerson = {
  id: string
  name: string
}

export const ticketActivityTypes = [
  'CREATED',
  'STATUS_CHANGED',
  'PRIORITY_CHANGED',
  'SOLUTION_UPDATED',
  'ASSIGNED',
  'UNASSIGNED',
] as const
export type TicketActivityType = (typeof ticketActivityTypes)[number]

export type Ticket = {
  id: string
  code: string
  title: string
  description: string
  status: TicketStatus
  priority: TicketPriority
  solution: string | null
  createdAt: string
  updatedAt: string
  assignedTechnician: TicketPerson | null
  activities?: TicketActivity[]
}

export type TicketActivity = {
  id: string
  type: TicketActivityType
  fromStatus: TicketStatus | null
  toStatus: TicketStatus | null
  fromPriority: TicketPriority | null
  toPriority: TicketPriority | null
  fromSolution: string | null
  toSolution: string | null
  createdAt: string
  actor: TicketPerson | null
  fromAssignee: TicketPerson | null
  toAssignee: TicketPerson | null
}

export const priorityLabels: Record<TicketPriority, string> = {
  LOW: 'Baja',
  MEDIUM: 'Media',
  HIGH: 'Alta',
  URGENT: 'Urgente',
}

export const statusLabels: Record<TicketStatus, string> = {
  OPEN: 'Abierto',
  IN_PROGRESS: 'En progreso',
  RESOLVED: 'Resuelto',
  CLOSED: 'Cerrado',
}

export type CreateTicketInput = {
  title: string
  description: string
  priority: TicketPriority
}
