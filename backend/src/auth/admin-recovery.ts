import { UserActivityType, UserRole, type Prisma, type PrismaClient } from '../generated/prisma/client.js'
import { hashPassword, validatePassword } from './password.js'

export class AdminRecoveryError extends Error {}

export type AdminAccountSummary = {
  name: string
  email: string
  isActive: boolean
}

export async function listAdminAccounts(database: PrismaClient): Promise<AdminAccountSummary[]> {
  return database.user.findMany({
    where: { role: UserRole.ADMIN },
    orderBy: { email: 'asc' },
    select: { name: true, email: true, isActive: true },
  })
}

export async function resetAdminPassword(
  database: PrismaClient,
  emailInput: string,
  password: string,
): Promise<{ revokedSessions: number }> {
  const email = emailInput.trim().toLowerCase()
  if (Buffer.byteLength(email, 'utf8') > 320 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new AdminRecoveryError('Ingresa una dirección de correo válida.')
  }
  if (!validatePassword(password)) {
    throw new AdminRecoveryError('La contraseña debe tener al menos 12 caracteres y no superar 1024 bytes.')
  }

  const passwordHash = await hashPassword(password)
  return database.$transaction(async (transaction: Prisma.TransactionClient) => {
    const admin = await transaction.user.findUnique({
      where: { email },
      select: { id: true, role: true },
    })
    if (!admin || admin.role !== UserRole.ADMIN) {
      throw new AdminRecoveryError('No se encontró una cuenta ADMIN con ese correo.')
    }

    // Guardar la condición del rol en la escritura protege también ante un cambio concurrente.
    const update = await transaction.user.updateMany({
      where: { id: admin.id, role: UserRole.ADMIN },
      data: { passwordHash },
    })
    if (update.count !== 1) {
      throw new AdminRecoveryError('La cuenta ya no tiene el rol ADMIN; no se cambió la contraseña.')
    }

    // La recuperación por CLI no tiene sesión: el actor queda nulo para distinguirla de un ADMIN.
    await transaction.userActivity.create({
      data: { type: UserActivityType.PASSWORD_RESET, actorUserId: null, subjectUserId: admin.id },
    })

    const sessions = await transaction.session.updateMany({
      where: { userId: admin.id, revokedAt: null },
      data: { revokedAt: new Date() },
    })
    return { revokedSessions: sessions.count }
  })
}
