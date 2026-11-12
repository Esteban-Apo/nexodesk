import assert from 'node:assert/strict'
import { test } from 'node:test'
import { assertTestDatabase } from './preflight.mjs'

test('allows the isolated nexodesk_test database', () => {
  assert.doesNotThrow(() => assertTestDatabase('postgresql://tester:secret@localhost:5433/nexodesk_test?schema=public'))
})

test('rejects the primary database and other database names', () => {
  assert.throws(
    () => assertTestDatabase('postgresql://tester:secret@localhost:5433/nexodesk?schema=public'),
    /only nexodesk_test is allowed/,
  )
  assert.throws(() => assertTestDatabase(''), /DATABASE_URL must point to nexodesk_test/)
})
