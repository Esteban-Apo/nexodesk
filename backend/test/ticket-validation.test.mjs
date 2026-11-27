import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  validateTicketInput,
  validateTicketPriorityInput,
  validateTicketSolutionInput,
} from '../dist/routes/tickets.js'
import { validateUpdateUserInput } from '../dist/routes/users.js'
import { validatePassword } from '../dist/auth/password.js'

test('valida y recorta el ticket; usa prioridad MEDIUM por omisión', () => {
  const result = validateTicketInput({
    title: '  Acceso VPN  ',
    description: '  No conecta.  ',
  })

  assert.equal(result.valid, true)
  if (result.valid) {
    assert.equal(result.value.title, 'Acceso VPN')
    assert.equal(result.value.description, 'No conecta.')
    assert.equal(result.value.priority, 'MEDIUM')
  }
})

test('rechaza título vacío y títulos superiores a 200 caracteres', () => {
  assert.equal(
    validateTicketInput({ title: '   ', description: 'Detalle' }).valid,
    false,
  )
  assert.equal(
    validateTicketInput({ title: 'x'.repeat(201), description: 'Detalle' }).valid,
    false,
  )
})

test('valida la prioridad real de Prisma y rechaza campos del servidor', () => {
  const valid = validateTicketInput({
    title: 'Acceso VPN',
    description: 'No conecta.',
    priority: 'HIGH',
  })
  const invalidPriority = validateTicketInput({
    title: 'Acceso VPN',
    description: 'No conecta.',
    priority: 'CRITICAL',
  })
  const clientCode = validateTicketInput({
    title: 'Acceso VPN',
    description: 'No conecta.',
    code: 'NX-000001',
  })

  assert.equal(valid.valid, true)
  assert.equal(invalidPriority.valid, false)
  assert.equal(clientCode.valid, false)
})

test('valida prioridad de técnico y solución con límites explícitos', () => {
  assert.deepEqual(validateTicketPriorityInput({ priority: 'URGENT' }), { valid: true, value: 'URGENT' })
  assert.equal(validateTicketPriorityInput({ priority: 'CRITICAL' }).valid, false)
  assert.equal(validateTicketPriorityInput({ priority: 'HIGH', status: 'OPEN' }).valid, false)
  assert.deepEqual(validateTicketSolutionInput({ solution: '  Reinicio validado  ' }), {
    valid: true,
    value: 'Reinicio validado',
  })
  assert.equal(validateTicketSolutionInput({ solution: '  ' }).valid, false)
  assert.equal(validateTicketSolutionInput({ solution: 'x'.repeat(10001) }).valid, false)
  assert.equal(validateTicketSolutionInput({ solution: 'ok', status: 'RESOLVED' }).valid, false)
})

test('valida y normaliza la edición de datos básicos de usuario', () => {
  assert.deepEqual(validateUpdateUserInput({ name: '  Ana Pérez ', email: ' ANA@EXAMPLE.TEST ' }), {
    valid: true,
    value: { name: 'Ana Pérez', email: 'ana@example.test' },
  })
  assert.equal(validateUpdateUserInput({ name: '  ' }).valid, false)
  assert.equal(validateUpdateUserInput({ email: 'no-es-correo' }).valid, false)
  assert.equal(validateUpdateUserInput({ password: 'Una-contraseña-segura' }).valid, false)
})

test('valida el mínimo y el tamaño máximo de una contraseña', () => {
  assert.equal(validatePassword('Una-clave-segura-2026!'), true)
  assert.equal(validatePassword('corta'), false)
  assert.equal(validatePassword('ñ'.repeat(513)), false)
})
