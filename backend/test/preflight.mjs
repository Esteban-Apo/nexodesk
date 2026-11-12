import 'dotenv/config'

const permittedDatabase = 'nexodesk_test'

export function assertTestDatabase(value = process.env.DATABASE_URL) {
  if (!value) {
    throw new Error(`Refusing to run tests: DATABASE_URL must point to ${permittedDatabase}.`)
  }

  let databaseName = ''
  try {
    const connection = new URL(value)
    databaseName = decodeURIComponent(connection.pathname.replace(/^\//, ''))
  } catch {
    throw new Error(`Refusing to run tests: DATABASE_URL is invalid; expected database ${permittedDatabase}.`)
  }

  if (databaseName !== permittedDatabase) {
    throw new Error(`Refusing to run tests against database "${databaseName || '(empty)'}"; only ${permittedDatabase} is allowed.`)
  }
}

assertTestDatabase()
