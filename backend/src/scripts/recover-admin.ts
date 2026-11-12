import { emitKeypressEvents } from 'node:readline'
import { createInterface } from 'node:readline/promises'
import { AdminRecoveryError, listAdminAccounts, resetAdminPassword } from '../auth/admin-recovery.js'
import { logAuthError } from '../auth/security.js'
import { prisma } from '../lib/prisma.js'

function readHidden(prompt: string): Promise<string> {
  if (!process.stdin.isTTY || typeof process.stdin.setRawMode !== 'function') {
    return Promise.reject(new AdminRecoveryError('La recuperación requiere una terminal interactiva.'))
  }

  emitKeypressEvents(process.stdin)
  process.stdin.setRawMode(true)
  process.stdin.resume()
  process.stdout.write(prompt)

  return new Promise((resolve, reject) => {
    let value = ''
    const cleanup = () => {
      process.stdin.off('keypress', onKeypress)
      process.stdin.setRawMode(false)
      process.stdout.write('\n')
    }
    const onKeypress = (character: string, key: { name?: string; ctrl?: boolean }) => {
      if (key.ctrl && key.name === 'c') {
        cleanup()
        reject(new AdminRecoveryError('Operación cancelada.'))
        return
      }
      if (key.name === 'return' || key.name === 'enter') {
        cleanup()
        resolve(value)
        return
      }
      if (key.name === 'backspace') {
        value = value.slice(0, -1)
        process.stdout.write('\b \b')
        return
      }
      if (character && !key.ctrl && character >= ' ') {
        value += character
        process.stdout.write('*')
      }
    }
    process.stdin.on('keypress', onKeypress)
  })
}

async function recoverAdmin(): Promise<void> {
  if (!process.stdin.isTTY) throw new AdminRecoveryError('La recuperación requiere una terminal interactiva.')

  const admins = await listAdminAccounts(prisma)
  if (admins.length === 0) {
    process.stdout.write('No hay cuentas ADMIN registradas.\n')
    return
  }

  process.stdout.write('Cuentas ADMIN:\n')
  for (const admin of admins) {
    process.stdout.write(`- ${admin.name} | ${admin.email} | ${admin.isActive ? 'Activa' : 'Inactiva'}\n`)
  }

  const terminal = createInterface({ input: process.stdin, output: process.stdout })
  const email = (await terminal.question('Correo de la cuenta ADMIN que recuperar: ')).trim().toLowerCase()
  terminal.close()

  const password = await readHidden('Nueva contraseña (mínimo 12 caracteres): ')
  const confirmation = await readHidden('Repite la nueva contraseña: ')
  if (password !== confirmation) throw new AdminRecoveryError('Las contraseñas no coinciden.')

  const result = await resetAdminPassword(prisma, email, password)
  process.stdout.write(`Contraseña restablecida para ${email}. Sesiones revocadas: ${result.revokedSessions}.\n`)
}

try {
  await recoverAdmin()
} catch (error: unknown) {
  if (!(error instanceof AdminRecoveryError)) logAuthError('auth:recover-admin', error)
  const message = error instanceof AdminRecoveryError ? error.message : 'Error interno. Revisa la conexión configurada.'
  process.stderr.write(`No se pudo recuperar el acceso: ${message}\n`)
  process.exitCode = 1
} finally {
  await prisma.$disconnect()
}
