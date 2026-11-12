import { Router, type Request } from 'express'
import { Prisma, TicketActivityType, UserActivityType, UserRole } from '../generated/prisma/client.js'
import { logAuthError } from '../auth/security.js'
import { prisma } from '../lib/prisma.js'
import { requireAuth, requireCsrf, requireRoles } from '../middleware/auth.js'
import { hashPassword, validatePassword } from '../auth/password.js'

type CreateUserInput = {
  name: string
  email: string
  password: string
  role: UserRole
}

type CreateUserValidation =
  | { valid: true; value: CreateUserInput }
  | { valid: false; error: string }

type UpdateUserInput = {
  name?: string
  email?: string
  role?: UserRole
  isActive?: boolean
}

type UpdateUserValidation =
  | { valid: true; value: UpdateUserInput }
  | { valid: false; error: string }

const allowedRoles = new Set<string>(Object.values(UserRole))
const userSelect = {
  id: true,
  name: true,
  email: true,
  role: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.UserSelect
const userActivitySelect = {
  id: true,
  type: true,
  fromRole: true,
  toRole: true,
  fromIsActive: true,
  toIsActive: true,
  fromName: true,
  toName: true,
  fromEmail: true,
  toEmail: true,
  createdAt: true,
  actor: { select: { id: true, name: true } },
} satisfies Prisma.UserActivitySelect

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isUserRole(value: unknown): value is UserRole {
  return typeof value === 'string' && allowedRoles.has(value)
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
}

export function validateCreateUserInput(input: unknown): CreateUserValidation {
  if (!isRecord(input)) return { valid: false, error: 'El cuerpo debe ser un objeto JSON.' }

  const unknownFields = Object.keys(input).filter(
    (field) => !['name', 'email', 'password', 'role'].includes(field),
  )
  if (unknownFields.length > 0) {
    return { valid: false, error: 'El cuerpo contiene campos no permitidos.' }
  }

  if (typeof input.name !== 'string' || input.name.trim().length === 0 || [...input.name.trim()].length > 120) {
    return { valid: false, error: 'name debe tener entre 1 y 120 caracteres.' }
  }

  if (typeof input.email !== 'string') {
    return { valid: false, error: 'Ingresa una dirección de correo válida.' }
  }
  const email = input.email.trim().toLowerCase()
  if (
    Buffer.byteLength(email, 'utf8') > 320 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  ) {
    return { valid: false, error: 'Ingresa una dirección de correo válida.' }
  }

  if (typeof input.password !== 'string' || !validatePassword(input.password)) {
    return { valid: false, error: 'La contraseña debe tener al menos 12 caracteres y no superar 1024 bytes.' }
  }

  const role = input.role === undefined ? UserRole.REQUESTER : input.role
  if (!isUserRole(role)) {
    return { valid: false, error: `role debe ser uno de estos valores: ${[...allowedRoles].join(', ')}.` }
  }

  return {
    valid: true,
    value: { name: input.name.trim(), email, password: input.password, role },
  }
}

export function validateUpdateUserInput(input: unknown): UpdateUserValidation {
  if (!isRecord(input)) return { valid: false, error: 'El cuerpo debe ser un objeto JSON.' }

  const unknownFields = Object.keys(input).filter((field) => !['name', 'email', 'role', 'isActive'].includes(field))
  if (unknownFields.length > 0) {
    return { valid: false, error: 'Solo se pueden actualizar name, email, role e isActive.' }
  }
  if (Object.keys(input).length === 0) {
    return { valid: false, error: 'Indica al menos un campo para actualizar.' }
  }
  if (Object.hasOwn(input, 'role') && !isUserRole(input.role)) {
    return { valid: false, error: `role debe ser uno de estos valores: ${[...allowedRoles].join(', ')}.` }
  }
  if (Object.hasOwn(input, 'isActive') && typeof input.isActive !== 'boolean') {
    return { valid: false, error: 'isActive debe ser un valor booleano.' }
  }
  if (Object.hasOwn(input, 'name') && (
    typeof input.name !== 'string' || input.name.trim().length === 0 || [...input.name.trim()].length > 120
  )) {
    return { valid: false, error: 'name debe tener entre 1 y 120 caracteres.' }
  }
  if (Object.hasOwn(input, 'email') && typeof input.email !== 'string') {
    return { valid: false, error: 'Ingresa una dirección de correo válida.' }
  }
  const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : undefined
  if (email !== undefined && (
    Buffer.byteLength(email, 'utf8') > 320 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  )) {
    return { valid: false, error: 'Ingresa una dirección de correo válida.' }
  }

  return {
    valid: true,
    value: {
      ...(Object.hasOwn(input, 'name') ? { name: (input.name as string).trim() } : {}),
      ...(email !== undefined ? { email } : {}),
      ...(Object.hasOwn(input, 'role') ? { role: input.role as UserRole } : {}),
      ...(Object.hasOwn(input, 'isActive') ? { isActive: input.isActive as boolean } : {}),
    },
  }
}

export function wouldRemoveLastActiveAdmin(
  activeAdminCount: number,
  currentRole: UserRole,
  currentIsActive: boolean,
  nextRole: UserRole,
  nextIsActive: boolean,
): boolean {
  return currentRole === UserRole.ADMIN && currentIsActive &&
    (nextRole !== UserRole.ADMIN || !nextIsActive) && activeAdminCount <= 1
}

async function acquireAdminLifecycleLock(transaction: Prisma.TransactionClient): Promise<void> {
  // Compartido con auth:create-admin para serializar el ciclo de vida de administradores.
  await transaction.$queryRaw<Array<{ lock: string }>>`
    SELECT pg_advisory_xact_lock(183624091)::text AS lock
  `
}

async function unassignTechnicianTickets(
  transaction: Prisma.TransactionClient,
  technicianId: string,
  actorUserId: string,
): Promise<void> {
  const assignedTickets = await transaction.ticket.findMany({
    where: { assignedTechnicianId: technicianId },
    select: { id: true },
  })

  for (const ticket of assignedTickets) {
    const result = await transaction.ticket.updateMany({
      where: { id: ticket.id, assignedTechnicianId: technicianId },
      data: { assignedTechnicianId: null },
    })
    if (result.count === 1) {
      await transaction.ticketActivity.create({
        data: {
          ticketId: ticket.id,
          type: TicketActivityType.UNASSIGNED,
          fromAssigneeId: technicianId,
          actorUserId,
        },
      })
    }
  }
}

const usersRouter = Router()

// La identidad y el rol se obtienen de la sesión validada por el middleware central.
usersRouter.use(requireAuth)

usersRouter.get('/', requireRoles(UserRole.ADMIN), async (request, response) => {
  const where: Prisma.UserWhereInput = {}
  const roleFilter = request.query.role
  const activeFilter = request.query.active
  if (roleFilter !== undefined) {
    if (typeof roleFilter !== 'string' || !isUserRole(roleFilter)) {
      response.status(400).json({ error: 'El filtro role no es válido.' })
      return
    }
    where.role = roleFilter
  }
  if (activeFilter !== undefined) {
    if (activeFilter !== 'true' && activeFilter !== 'false') {
      response.status(400).json({ error: 'El filtro active debe ser true o false.' })
      return
    }
    where.isActive = activeFilter === 'true'
  }

  try {
    const users = await prisma.user.findMany({
      where,
      select: userSelect,
      orderBy: { createdAt: 'desc' },
    })
    response.status(200).json(users)
  } catch (error: unknown) {
    logAuthError('GET /api/users', error)
    response.status(500).json({ error: 'No se pudieron consultar los usuarios.' })
  }
})

usersRouter.get('/:id/activity', requireRoles(UserRole.ADMIN), async (request: Request<{ id: string }>, response) => {
  if (!isUuid(request.params.id)) {
    response.status(400).json({ error: 'El identificador del usuario no es válido.' })
    return
  }

  try {
    const activities = await prisma.userActivity.findMany({
      where: { subjectUserId: request.params.id },
      select: userActivitySelect,
      orderBy: { createdAt: 'desc' },
      take: 100,
    })
    response.status(200).json(activities)
  } catch (error: unknown) {
    logAuthError('GET /api/users/:id/activity', error)
    response.status(500).json({ error: 'No se pudo consultar el historial del usuario.' })
  }
})

usersRouter.post('/', requireCsrf, requireRoles(UserRole.ADMIN), async (request: Request<Record<string, never>, unknown, unknown>, response) => {
  const actorUserId = request.auth?.userId
  if (!actorUserId) {
    response.status(401).json({ error: 'Se requiere una sesión válida.' })
    return
  }
  const validation = validateCreateUserInput(request.body)
  if (!validation.valid) {
    response.status(400).json({ error: validation.error })
    return
  }

  try {
    const passwordHash = await hashPassword(validation.value.password)
    const createdUser = await prisma.$transaction(async (transaction) => {
      await acquireAdminLifecycleLock(transaction)
      const user = await transaction.user.create({
        data: {
          name: validation.value.name,
          email: validation.value.email,
          passwordHash,
          role: validation.value.role,
          isActive: true,
        },
        select: userSelect,
      })
      await transaction.userActivity.create({
        data: {
          type: UserActivityType.CREATED,
          actorUserId,
          subjectUserId: user.id,
          toRole: user.role,
          toIsActive: user.isActive,
        },
      })
      return user
    })
    response.status(201).json(createdUser)
  } catch (error: unknown) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      response.status(409).json({ error: 'Ya existe una cuenta con ese correo.' })
      return
    }
    logAuthError('POST /api/users', error)
    response.status(500).json({ error: 'No se pudo crear el usuario.' })
  }
})

usersRouter.patch('/:id', requireCsrf, requireRoles(UserRole.ADMIN), async (request: Request<{ id: string }, unknown, unknown>, response) => {
  const actorUserId = request.auth?.userId
  if (!actorUserId) {
    response.status(401).json({ error: 'Se requiere una sesión válida.' })
    return
  }
  if (!isUuid(request.params.id)) {
    response.status(400).json({ error: 'El identificador del usuario no es válido.' })
    return
  }
  const validation = validateUpdateUserInput(request.body)
  if (!validation.valid) {
    response.status(400).json({ error: validation.error })
    return
  }

  try {
    const result = await prisma.$transaction(async (transaction) => {
      await acquireAdminLifecycleLock(transaction)
      const current = await transaction.user.findUnique({
        where: { id: request.params.id },
        select: { id: true, name: true, email: true, role: true, isActive: true },
      })
      if (!current) return { kind: 'not-found' as const }

      const nextRole = validation.value.role ?? current.role
      const nextIsActive = validation.value.isActive ?? current.isActive
      if (current.role === UserRole.ADMIN && current.isActive &&
        (nextRole !== current.role || nextIsActive !== current.isActive)) {
        const activeAdminCount = await transaction.user.count({
          where: { role: UserRole.ADMIN, isActive: true },
        })
        if (wouldRemoveLastActiveAdmin(
          activeAdminCount,
          current.role,
          current.isActive,
          nextRole,
          nextIsActive,
        )) return { kind: 'last-admin' as const }
      }

      const user = await transaction.user.update({
        where: { id: current.id },
        data: { ...validation.value, role: nextRole, isActive: nextIsActive },
        select: userSelect,
      })

      const nextName = validation.value.name ?? current.name
      const nextEmail = validation.value.email ?? current.email
      if (current.name !== nextName || current.email !== nextEmail) {
        await transaction.userActivity.create({
          data: {
            type: UserActivityType.PROFILE_UPDATED,
            actorUserId,
            subjectUserId: current.id,
            ...(current.name !== nextName ? { fromName: current.name, toName: nextName } : {}),
            ...(current.email !== nextEmail ? { fromEmail: current.email, toEmail: nextEmail } : {}),
          },
        })
      }
      if (current.role !== nextRole) {
        await transaction.userActivity.create({
          data: {
            type: UserActivityType.ROLE_CHANGED,
            actorUserId,
            subjectUserId: current.id,
            fromRole: current.role,
            toRole: nextRole,
          },
        })
      }
      if (current.isActive !== nextIsActive) {
        await transaction.userActivity.create({
          data: {
            type: nextIsActive ? UserActivityType.ACTIVATED : UserActivityType.DEACTIVATED,
            actorUserId,
            subjectUserId: current.id,
            fromIsActive: current.isActive,
            toIsActive: nextIsActive,
          },
        })
        if (!nextIsActive) {
          await transaction.session.updateMany({
            where: { userId: current.id, revokedAt: null },
            data: { revokedAt: new Date() },
          })
        }
      }

      if (current.role === UserRole.TECHNICIAN &&
        (nextRole !== UserRole.TECHNICIAN || !nextIsActive)) {
        await unassignTechnicianTickets(transaction, current.id, actorUserId)
      }

      return { kind: 'updated' as const, user }
    })

    if (result.kind === 'not-found') {
      response.status(404).json({ error: 'No se encontró el usuario solicitado.' })
      return
    }
    if (result.kind === 'last-admin') {
      response.status(409).json({ error: 'No se puede desactivar o cambiar el rol del único administrador activo.' })
      return
    }
    response.status(200).json(result.user)
  } catch (error: unknown) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      response.status(409).json({ error: 'Ya existe una cuenta con ese correo.' })
      return
    }
    logAuthError('PATCH /api/users/:id', error)
    response.status(500).json({ error: 'No se pudo actualizar el usuario.' })
  }
})

usersRouter.post('/:id/password', requireCsrf, requireRoles(UserRole.ADMIN), async (request: Request<{ id: string }, unknown, unknown>, response) => {
  const actorUserId = request.auth?.userId
  if (!actorUserId) {
    response.status(401).json({ error: 'Se requiere una sesión válida.' })
    return
  }
  if (!isUuid(request.params.id)) {
    response.status(400).json({ error: 'El identificador del usuario no es válido.' })
    return
  }
  if (!isRecord(request.body) || Object.keys(request.body).some((field) => field !== 'password')) {
    response.status(400).json({ error: 'El cuerpo debe contener únicamente password.' })
    return
  }
  if (typeof request.body.password !== 'string' || !validatePassword(request.body.password)) {
    response.status(400).json({ error: 'La contraseña debe tener al menos 12 caracteres y no superar 1024 bytes.' })
    return
  }

  try {
    const passwordHash = await hashPassword(request.body.password)
    const result = await prisma.$transaction(async (transaction) => {
      const user = await transaction.user.findUnique({
        where: { id: request.params.id },
        select: { id: true },
      })
      if (!user) return { kind: 'not-found' as const }

      const update = await transaction.user.updateMany({
        where: { id: user.id },
        data: { passwordHash },
      })
      if (update.count !== 1) return { kind: 'not-found' as const }
      await transaction.userActivity.create({
        data: { type: UserActivityType.PASSWORD_RESET, actorUserId, subjectUserId: user.id },
      })
      const sessions = await transaction.session.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: new Date() },
      })
      return { kind: 'updated' as const, revokedSessions: sessions.count }
    })
    if (result.kind === 'not-found') {
      response.status(404).json({ error: 'No se encontró el usuario solicitado.' })
      return
    }
    response.status(200).json({ success: true, revokedSessions: result.revokedSessions })
  } catch (error: unknown) {
    logAuthError('POST /api/users/:id/password', error)
    response.status(500).json({ error: 'No se pudo restablecer la contraseña.' })
  }
})

export default usersRouter
