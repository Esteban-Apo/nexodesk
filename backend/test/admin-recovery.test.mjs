import assert from 'node:assert/strict'
import { test } from 'node:test'
import argon2 from 'argon2'
import { AdminRecoveryError, listAdminAccounts, resetAdminPassword } from '../dist/auth/admin-recovery.js'

function mockDatabase({ account = { id: 'admin-1', role: 'ADMIN' }, revokedSessions = 2 } = {}) {
  const calls = {
    userFindMany: undefined,
    userFindUnique: undefined,
    userUpdateMany: undefined,
    sessionUpdateMany: undefined,
    userActivityCreate: undefined,
  }
  const transaction = {
    user: {
      findUnique: async (query) => {
        calls.userFindUnique = query
        return account
      },
      updateMany: async (query) => {
        calls.userUpdateMany = query
        return { count: 1 }
      },
    },
    session: {
      updateMany: async (query) => {
        calls.sessionUpdateMany = query
        return { count: revokedSessions }
      },
    },
    userActivity: {
      create: async (query) => {
        calls.userActivityCreate = query
        return { id: 'activity-1' }
      },
    },
  }
  return {
    calls,
    user: {
      findMany: async (query) => {
        calls.userFindMany = query
        return [{ name: 'Admin', email: 'admin@example.test', isActive: false }]
      },
    },
    $transaction: async (callback) => callback(transaction),
  }
}

test('lista solo nombre, correo y estado de las cuentas ADMIN', async () => {
  const database = mockDatabase()
  const result = await listAdminAccounts(database)

  assert.deepEqual(result, [{ name: 'Admin', email: 'admin@example.test', isActive: false }])
  assert.deepEqual(database.calls.userFindMany, {
    where: { role: 'ADMIN' },
    orderBy: { email: 'asc' },
    select: { name: true, email: true, isActive: true },
  })
})

test('restablece solo el hash y revoca las sesiones de la cuenta ADMIN', async () => {
  const database = mockDatabase()
  const password = 'NexoDesk-New-Password-2026!'
  const result = await resetAdminPassword(database, ' ADMIN@EXAMPLE.TEST ', password)

  assert.equal(result.revokedSessions, 2)
  assert.deepEqual(database.calls.userFindUnique, {
    where: { email: 'admin@example.test' },
    select: { id: true, role: true },
  })
  assert.deepEqual(database.calls.userUpdateMany.where, { id: 'admin-1', role: 'ADMIN' })
  assert.deepEqual(Object.keys(database.calls.userUpdateMany.data), ['passwordHash'])
  assert.match(database.calls.userUpdateMany.data.passwordHash, /^\$argon2id\$/)
  assert.equal(await argon2.verify(database.calls.userUpdateMany.data.passwordHash, password), true)
  assert.deepEqual(database.calls.sessionUpdateMany.where, { userId: 'admin-1', revokedAt: null })
  assert.ok(database.calls.sessionUpdateMany.data.revokedAt instanceof Date)
  assert.deepEqual(database.calls.userActivityCreate, {
    data: { type: 'PASSWORD_RESET', actorUserId: null, subjectUserId: 'admin-1' },
  })
})

test('rechaza correos inexistentes y usuarios que no son ADMIN sin cambiar registros', async () => {
  for (const account of [null, { id: 'user-1', role: 'TECHNICIAN' }]) {
    const database = mockDatabase({ account })
    await assert.rejects(
      resetAdminPassword(database, 'user@example.test', 'NexoDesk-New-Password-2026!'),
      AdminRecoveryError,
    )
    assert.equal(database.calls.userUpdateMany, undefined)
    assert.equal(database.calls.sessionUpdateMany, undefined)
    assert.equal(database.calls.userActivityCreate, undefined)
  }
})

test('rechaza contraseñas inválidas antes de consultar la cuenta', async () => {
  const database = mockDatabase()
  await assert.rejects(resetAdminPassword(database, 'admin@example.test', 'short'), AdminRecoveryError)
  assert.equal(database.calls.userFindUnique, undefined)
  assert.equal(database.calls.userUpdateMany, undefined)
})

test('no restablece si la cuenta pierde el rol ADMIN antes de la actualización', async () => {
  const database = mockDatabase()
  database.$transaction = async (callback) => callback({
    user: {
      findUnique: async () => ({ id: 'admin-1', role: 'ADMIN' }),
      updateMany: async () => ({ count: 0 }),
    },
    session: { updateMany: async () => assert.fail('No deben revocarse sesiones si no se actualizó la cuenta.') },
    userActivity: { create: async () => assert.fail('No debe registrarse actividad si no se actualizó la cuenta.') },
  })
  await assert.rejects(
    resetAdminPassword(database, 'admin@example.test', 'NexoDesk-New-Password-2026!'),
    AdminRecoveryError,
  )
})
