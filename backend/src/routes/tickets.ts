import { Router, type Request, type Response } from 'express'
import { Prisma, TicketActivityType, TicketPriority, TicketStatus, UserRole } from '../generated/prisma/client.js'
import { TICKET_CREATION_ROLES, TICKET_STATUS_ROLES, ticketVisibilityWhere } from '../auth/authorization.js'
import { prisma } from '../lib/prisma.js'
import { requireAuth, requireCsrf, requireRoles } from '../middleware/auth.js'

type TicketInput = {
  title: string
  description: string
  priority: TicketPriority
}

type TicketInputResult =
  | { valid: true; value: TicketInput }
  | { valid: false; error: string }

const allowedPriorities = new Set<string>(Object.values(TicketPriority))
const allowedStatuses = new Set<string>(Object.values(TicketStatus))
const validStatusTransitions: Record<TicketStatus, readonly TicketStatus[]> = {
  [TicketStatus.OPEN]: [TicketStatus.IN_PROGRESS],
  [TicketStatus.IN_PROGRESS]: [TicketStatus.OPEN, TicketStatus.RESOLVED],
  [TicketStatus.RESOLVED]: [TicketStatus.IN_PROGRESS],
  [TicketStatus.CLOSED]: [],
}
const serverManagedFields = ['id', 'code', 'status', 'createdAt', 'updatedAt'] as const
const ticketSelect = {
  id: true,
  code: true,
  title: true,
  description: true,
  status: true,
  priority: true,
  solution: true,
  createdAt: true,
  updatedAt: true,
  assignedTechnician: { select: { id: true, name: true } },
} satisfies Prisma.TicketSelect
const ticketDetailSelect = {
  ...ticketSelect,
  activities: {
    orderBy: { createdAt: 'asc' },
    select: {
      id: true,
      type: true,
      fromStatus: true,
      toStatus: true,
      fromPriority: true,
      toPriority: true,
      fromSolution: true,
      toSolution: true,
      createdAt: true,
      actor: { select: { id: true, name: true } },
      fromAssignee: { select: { id: true, name: true } },
      toAssignee: { select: { id: true, name: true } },
    },
  },
} satisfies Prisma.TicketSelect

function isTicketPriority(value: unknown): value is TicketPriority {
  return typeof value === 'string' && allowedPriorities.has(value)
}

function isTicketStatus(value: unknown): value is TicketStatus {
  return typeof value === 'string' && allowedStatuses.has(value)
}

type TicketPriorityInputResult =
  | { valid: true; value: TicketPriority }
  | { valid: false; error: string }

export function validateTicketPriorityInput(input: unknown): TicketPriorityInputResult {
  if (!isRecord(input) || Object.keys(input).length !== 1 || !Object.hasOwn(input, 'priority')) {
    return { valid: false, error: 'El cuerpo debe contener únicamente priority.' }
  }
  if (!isTicketPriority(input.priority)) {
    return { valid: false, error: `priority debe ser uno de estos valores: ${[...allowedPriorities].join(', ')}.` }
  }
  return { valid: true, value: input.priority }
}

type TicketSolutionInputResult =
  | { valid: true; value: string }
  | { valid: false; error: string }

export function validateTicketSolutionInput(input: unknown): TicketSolutionInputResult {
  if (!isRecord(input) || Object.keys(input).length !== 1 || !Object.hasOwn(input, 'solution')) {
    return { valid: false, error: 'El cuerpo debe contener únicamente solution.' }
  }
  if (typeof input.solution !== 'string' || input.solution.trim().length === 0) {
    return { valid: false, error: 'solution es obligatorio y debe ser una cadena no vacía.' }
  }
  const solution = input.solution.trim()
  if ([...solution].length > 10000) {
    return { valid: false, error: 'solution no puede superar los 10000 caracteres.' }
  }
  return { valid: true, value: solution }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function redactSensitiveDetails(message: string): string {
  return message
    .replace(/(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?):\/\/[^\s"']+/gi, '[connection string redacted]')
    .replace(/\b(password|passwd|token|secret|authorization|api[_-]?key)\s*[=:]\s*[^\s,;]+/gi, '$1=[redacted]')
    .slice(0, 1000)
}

function logDatabaseError(operation: string, error: unknown): void {
  const name = isRecord(error) && typeof error.name === 'string' ? error.name : 'UnknownError'
  const message = isRecord(error) && typeof error.message === 'string' ? error.message : 'Unknown error'
  const code = isRecord(error) && typeof error.code === 'string' ? error.code : undefined
  const meta = isRecord(error) && isRecord(error.meta) ? error.meta : undefined
  const databaseCode = meta && typeof meta.code === 'string' ? meta.code : undefined
  const details: Record<string, string> = {
    name: redactSensitiveDetails(name),
    message: redactSensitiveDetails(message),
  }

  if (code && /^P\d{4}$/.test(code)) details.prismaCode = code
  if (databaseCode && /^[0-9A-Z]{5}$/.test(databaseCode)) details.databaseCode = databaseCode
  else if (code && /^[0-9A-Z]{5}$/.test(code)) details.databaseCode = code

  console.error(`Error en ${operation}:`, details)
}

export function validateTicketInput(input: unknown): TicketInputResult {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return { valid: false, error: 'El cuerpo debe ser un objeto JSON.' }
  }

  const body = input as Record<string, unknown>
  if (serverManagedFields.some((field) => Object.hasOwn(body, field))) {
    return { valid: false, error: 'id, code, status y fechas son administrados por el servidor.' }
  }

  const unknownFields = Object.keys(body).filter(
    (field) => !['title', 'description', 'priority'].includes(field),
  )
  if (unknownFields.length > 0) {
    return { valid: false, error: 'El cuerpo contiene campos no permitidos.' }
  }

  if (typeof body.title !== 'string' || body.title.trim().length === 0) {
    return { valid: false, error: 'title es obligatorio y debe ser una cadena no vacía.' }
  }

  const title = body.title.trim()
  if ([...title].length > 200) {
    return { valid: false, error: 'title no puede superar los 200 caracteres.' }
  }

  if (typeof body.description !== 'string' || body.description.trim().length === 0) {
    return {
      valid: false,
      error: 'description es obligatorio y debe ser una cadena no vacía.',
    }
  }

  const description = body.description.trim()
  const priority = body.priority === undefined ? TicketPriority.MEDIUM : body.priority
  if (!isTicketPriority(priority)) {
    return {
      valid: false,
      error: `priority debe ser uno de estos valores: ${[...allowedPriorities].join(', ')}.`,
    }
  }

  return {
    valid: true,
    value: {
      title,
      description,
      priority,
    },
  }
}

const ticketsRouter = Router()

// Todas las operaciones de tickets, incluida su lectura, requieren una sesión.
ticketsRouter.use(requireAuth)

ticketsRouter.post(
  '/',
  requireCsrf,
  requireRoles(...TICKET_CREATION_ROLES),
  async (
    req: Request<Record<string, never>, unknown, unknown>,
    res: Response<unknown>,
  ) => {
    const authenticatedUserId = req.auth?.userId
    if (!authenticatedUserId) {
      return res.status(401).json({ error: 'Se requiere una sesión válida.' })
    }

    const validation = validateTicketInput(req.body)
    if (!validation.valid) {
      return res.status(400).json({ error: validation.error })
    }

    try {
      const [sequenceValue] = await prisma.$queryRaw<Array<{ value: string }>>`
        SELECT nextval('"public"."ticket_code_seq"')::text AS value
      `
      const code = `NX-${sequenceValue.value.padStart(6, '0')}`
      const ticket = await prisma.ticket.create({
        data: {
          ...validation.value,
          code,
          createdById: authenticatedUserId,
          activities: {
            create: {
              type: TicketActivityType.CREATED,
              toStatus: TicketStatus.OPEN,
              actorUserId: authenticatedUserId,
            },
          },
        },
        select: ticketSelect,
      })

      return res.status(201).json(ticket)
    } catch (error: unknown) {
      logDatabaseError('POST /api/tickets', error)
      return res.status(500).json({ error: 'No se pudo crear el ticket.' })
    }
  },
)

ticketsRouter.patch(
  '/:code/assignment',
  requireCsrf,
  requireRoles(UserRole.ADMIN),
  async (
    req: Request<{ code: string }, unknown, unknown>,
    res: Response<unknown>,
  ) => {
    const authenticatedUserId = req.auth?.userId
    if (!authenticatedUserId) {
      return res.status(401).json({ error: 'Se requiere una sesión válida.' })
    }
    if (!isRecord(req.body) || Object.keys(req.body).some((field) => field !== 'technicianId') ||
      !Object.hasOwn(req.body, 'technicianId') ||
      (req.body.technicianId !== null &&
        (typeof req.body.technicianId !== 'string' ||
          !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(req.body.technicianId)))) {
      return res.status(400).json({ error: 'technicianId debe ser el UUID de un técnico o null.' })
    }

    const technicianId = req.body.technicianId as string | null
    try {
      const result = await prisma.$transaction(async (transaction) => {
        if (technicianId !== null) {
          const [technician] = await transaction.$queryRaw<Array<{
            id: string
            role: UserRole
            isActive: boolean
          }>>`
            SELECT "id", "role"::text AS role, "isActive"
            FROM public."User"
            WHERE "id" = ${technicianId}::uuid
            FOR UPDATE
          `
          if (!technician) return { kind: 'technician-not-found' as const }
          if (technician.role !== UserRole.TECHNICIAN || !technician.isActive) {
            return { kind: 'invalid-technician' as const }
          }
        }

        const [current] = await transaction.$queryRaw<Array<{
          id: string
          assignedToId: string | null
        }>>`
          SELECT "id", "assignedToId"
          FROM public."Ticket"
          WHERE "code" = ${req.params.code}
          FOR UPDATE
        `
        if (!current) return { kind: 'ticket-not-found' as const }

        if (current.assignedToId !== technicianId) {
          await transaction.ticket.update({
            where: { id: current.id },
            data: { assignedToId: technicianId },
          })
          await transaction.ticketActivity.create({
            data: {
              ticketId: current.id,
              type: technicianId ? TicketActivityType.ASSIGNED : TicketActivityType.UNASSIGNED,
              fromAssigneeId: current.assignedToId,
              toAssigneeId: technicianId,
              actorUserId: authenticatedUserId,
            },
          })
        }

        const ticket = await transaction.ticket.findUnique({
          where: { id: current.id },
          select: ticketDetailSelect,
        })
        return ticket ? { kind: 'updated' as const, ticket } : { kind: 'ticket-not-found' as const }
      })

      if (result.kind === 'technician-not-found') {
        return res.status(404).json({ error: 'No se encontró el técnico solicitado.' })
      }
      if (result.kind === 'invalid-technician') {
        return res.status(400).json({ error: 'Solo se pueden asignar tickets a técnicos activos.' })
      }
      if (result.kind === 'ticket-not-found') {
        return res.status(404).json({ error: 'No se encontró el ticket solicitado.' })
      }
      return res.status(200).json(result.ticket)
    } catch (error: unknown) {
      logDatabaseError('PATCH /api/tickets/:code/assignment', error)
      return res.status(500).json({ error: 'No se pudo asignar el ticket.' })
    }
  },
)

ticketsRouter.get(
  '/workload',
  requireRoles(UserRole.ADMIN),
  async (
    _req: Request<Record<string, never>, unknown, unknown>,
    res: Response<unknown>,
  ) => {
    try {
      const [technicians, assignedCounts, activeCounts] = await Promise.all([
        prisma.user.findMany({
          where: { role: UserRole.TECHNICIAN, isActive: true },
          select: { id: true, name: true, email: true },
          orderBy: { name: 'asc' },
        }),
        prisma.ticket.groupBy({
          by: ['assignedToId'],
          where: { assignedToId: { not: null } },
          _count: { _all: true },
        }),
        prisma.ticket.groupBy({
          by: ['assignedToId'],
          where: {
            assignedToId: { not: null },
            status: { in: [TicketStatus.OPEN, TicketStatus.IN_PROGRESS] },
          },
          _count: { _all: true },
        }),
      ])
      const assignedByTechnician = new Map(assignedCounts.map((row) => [row.assignedToId, row._count._all]))
      const activeByTechnician = new Map(activeCounts.map((row) => [row.assignedToId, row._count._all]))
      return res.status(200).json(technicians.map((technician) => ({
        ...technician,
        assignedTicketCount: assignedByTechnician.get(technician.id) ?? 0,
        activeTicketCount: activeByTechnician.get(technician.id) ?? 0,
      })))
    } catch (error: unknown) {
      logDatabaseError('GET /api/tickets/workload', error)
      return res.status(500).json({ error: 'No se pudo consultar la carga de trabajo.' })
    }
  },
)

ticketsRouter.get(
  '/',
  async (
    _req: Request<Record<string, never>, unknown, unknown>,
    res: Response<unknown>,
  ) => {
    try {
      const tickets = await prisma.ticket.findMany({
        where: ticketVisibilityWhere(_req.auth!),
        select: ticketSelect,
        orderBy: { createdAt: 'desc' },
      })

      return res.status(200).json(tickets)
    } catch (error: unknown) {
      logDatabaseError('GET /api/tickets', error)
      return res.status(500).json({ error: 'No se pudieron consultar los tickets.' })
    }
  },
)

ticketsRouter.get(
  '/unassigned',
  requireRoles(UserRole.ADMIN),
  async (
    _req: Request<Record<string, never>, unknown, unknown>,
    res: Response<unknown>,
  ) => {
    try {
      const tickets = await prisma.ticket.findMany({
        where: { assignedToId: null },
        select: ticketSelect,
        orderBy: { createdAt: 'desc' },
      })
      return res.status(200).json(tickets)
    } catch (error: unknown) {
      logDatabaseError('GET /api/tickets/unassigned', error)
      return res.status(500).json({ error: 'No se pudieron consultar los tickets sin asignar.' })
    }
  },
)

ticketsRouter.get(
  '/:code',
  async (
    req: Request<{ code: string }, unknown, unknown>,
    res: Response<unknown>,
  ) => {
    try {
      const ticket = await prisma.ticket.findFirst({
        where: { code: req.params.code, ...ticketVisibilityWhere(req.auth!) },
        select: ticketDetailSelect,
      })

      if (!ticket) {
        return res.status(404).json({ error: 'No se encontró el ticket solicitado.' })
      }

      return res.status(200).json(ticket)
    } catch (error: unknown) {
      logDatabaseError('GET /api/tickets/:code', error)
      return res.status(500).json({ error: 'No se pudo consultar el ticket.' })
    }
  },
)

ticketsRouter.patch(
  '/:code/status',
  requireCsrf,
  requireRoles(...TICKET_STATUS_ROLES),
  async (
    req: Request<{ code: string }, unknown, unknown>,
    res: Response<unknown>,
  ) => {
    const authenticatedUserId = req.auth?.userId
    if (!authenticatedUserId) {
      return res.status(401).json({ error: 'Se requiere una sesión válida.' })
    }

    if (!isRecord(req.body) || !isTicketStatus(req.body.status)) {
      return res.status(400).json({
        error: `status debe ser uno de estos valores: ${[...allowedStatuses].join(', ')}.`,
      })
    }

    const nextStatus = req.body.status

    try {
      const result = await prisma.$transaction(async (transaction) => {
        const current = await transaction.ticket.findFirst({
          where: { code: req.params.code, ...ticketVisibilityWhere(req.auth!) },
          select: { id: true, status: true },
        })

        if (!current) return { kind: 'not-found' as const }
        if (!validStatusTransitions[current.status].includes(nextStatus)) {
          return { kind: 'invalid-transition' as const, status: current.status }
        }

        const changed = await transaction.ticket.updateMany({
          where: { id: current.id, status: current.status, assignedToId: authenticatedUserId },
          data: { status: nextStatus },
        })
        if (changed.count !== 1) return { kind: 'conflict' as const }

        await transaction.ticketActivity.create({
          data: {
            ticketId: current.id,
            fromStatus: current.status,
            toStatus: nextStatus,
            type: TicketActivityType.STATUS_CHANGED,
            actorUserId: authenticatedUserId,
          },
        })
        const ticket = await transaction.ticket.findUnique({
          where: { id: current.id },
          select: ticketDetailSelect,
        })
        return ticket ? { kind: 'updated' as const, ticket } : { kind: 'not-found' as const }
      })

      if (result.kind === 'not-found') {
        return res.status(404).json({ error: 'No se encontró el ticket solicitado.' })
      }
      if (result.kind === 'invalid-transition') {
        return res.status(409).json({
          error: `No se permite cambiar el ticket de ${result.status} a ${nextStatus}.`,
        })
      }
      if (result.kind === 'conflict') {
        return res.status(409).json({ error: 'El ticket cambió de estado. Vuelve a cargarlo e intenta de nuevo.' })
      }

      return res.status(200).json(result.ticket)
    } catch (error: unknown) {
      logDatabaseError('PATCH /api/tickets/:code/status', error)
      return res.status(500).json({ error: 'No se pudo actualizar el estado del ticket.' })
    }
  },
)

ticketsRouter.patch(
  '/:code/priority',
  requireCsrf,
  requireRoles(UserRole.TECHNICIAN),
  async (
    req: Request<{ code: string }, unknown, unknown>,
    res: Response<unknown>,
  ) => {
    const authenticatedUserId = req.auth?.userId
    if (!authenticatedUserId) return res.status(401).json({ error: 'Se requiere una sesión válida.' })
    const validation = validateTicketPriorityInput(req.body)
    if (!validation.valid) return res.status(400).json({ error: validation.error })

    try {
      const result = await prisma.$transaction(async (transaction) => {
        const current = await transaction.ticket.findFirst({
          where: { code: req.params.code, assignedToId: authenticatedUserId },
          select: { id: true, priority: true },
        })
        if (!current) return { kind: 'not-found' as const }
        if (current.priority !== validation.value) {
          const changed = await transaction.ticket.updateMany({
            where: { id: current.id, assignedToId: authenticatedUserId, priority: current.priority },
            data: { priority: validation.value },
          })
          if (changed.count !== 1) return { kind: 'conflict' as const }
          await transaction.ticketActivity.create({
            data: {
              ticketId: current.id,
              type: TicketActivityType.PRIORITY_CHANGED,
              fromPriority: current.priority,
              toPriority: validation.value,
              actorUserId: authenticatedUserId,
            },
          })
        }
        const ticket = await transaction.ticket.findUnique({ where: { id: current.id }, select: ticketDetailSelect })
        return ticket ? { kind: 'updated' as const, ticket } : { kind: 'not-found' as const }
      })
      if (result.kind === 'not-found') return res.status(404).json({ error: 'No se encontró el ticket solicitado.' })
      if (result.kind === 'conflict') return res.status(409).json({ error: 'El ticket cambió. Vuelve a cargarlo e intenta de nuevo.' })
      return res.status(200).json(result.ticket)
    } catch (error: unknown) {
      logDatabaseError('PATCH /api/tickets/:code/priority', error)
      return res.status(500).json({ error: 'No se pudo actualizar la prioridad del ticket.' })
    }
  },
)

ticketsRouter.patch(
  '/:code/solution',
  requireCsrf,
  requireRoles(UserRole.TECHNICIAN),
  async (
    req: Request<{ code: string }, unknown, unknown>,
    res: Response<unknown>,
  ) => {
    const authenticatedUserId = req.auth?.userId
    if (!authenticatedUserId) return res.status(401).json({ error: 'Se requiere una sesión válida.' })
    const validation = validateTicketSolutionInput(req.body)
    if (!validation.valid) return res.status(400).json({ error: validation.error })

    try {
      const result = await prisma.$transaction(async (transaction) => {
        const current = await transaction.ticket.findFirst({
          where: { code: req.params.code, assignedToId: authenticatedUserId },
          select: { id: true, solution: true },
        })
        if (!current) return { kind: 'not-found' as const }
        if (current.solution !== validation.value) {
          const changed = await transaction.ticket.updateMany({
            where: { id: current.id, assignedToId: authenticatedUserId, solution: current.solution },
            data: { solution: validation.value },
          })
          if (changed.count !== 1) return { kind: 'conflict' as const }
          await transaction.ticketActivity.create({
            data: {
              ticketId: current.id,
              type: TicketActivityType.SOLUTION_UPDATED,
              fromSolution: current.solution,
              toSolution: validation.value,
              actorUserId: authenticatedUserId,
            },
          })
        }
        const ticket = await transaction.ticket.findUnique({ where: { id: current.id }, select: ticketDetailSelect })
        return ticket ? { kind: 'updated' as const, ticket } : { kind: 'not-found' as const }
      })
      if (result.kind === 'not-found') return res.status(404).json({ error: 'No se encontró el ticket solicitado.' })
      if (result.kind === 'conflict') return res.status(409).json({ error: 'El ticket cambió. Vuelve a cargarlo e intenta de nuevo.' })
      return res.status(200).json(result.ticket)
    } catch (error: unknown) {
      logDatabaseError('PATCH /api/tickets/:code/solution', error)
      return res.status(500).json({ error: 'No se pudo registrar la solución del ticket.' })
    }
  },
)

export default ticketsRouter
