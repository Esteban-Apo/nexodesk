import 'dotenv/config'
import './preflight.mjs'
import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { after, before, test } from 'node:test'
import argon2 from 'argon2'
import { Client } from 'pg'
import { UserRole } from '../dist/generated/prisma/client.js'
import { app } from '../dist/app.js'
import { prisma } from '../dist/lib/prisma.js'
import {
  validateCreateUserInput,
  validateUpdateUserInput,
  wouldRemoveLastActiveAdmin,
} from '../dist/routes/users.js'

let server
let baseUrl
let serverAvailable = false
let databaseAvailable = false
const createdTicketIds = []
const createdUserIds = []
const fixturePassword = 'NexoDesk-Test-Only-Password-2026!'
const fixtureEmail = `nexodesk-test-${randomUUID()}@example.test`
const technicianEmail = `nexodesk-technician-${randomUUID()}@example.test`
const secondTechnicianEmail = `nexodesk-technician-second-${randomUUID()}@example.test`
const adminEmail = `nexodesk-admin-${randomUUID()}@example.test`
let fixtureUser
let technicianUser
let secondTechnicianUser
let adminUser
const sessionsByRole = {}

before(async () => {
  try {
    server = app.listen(0, '127.0.0.1')
    await once(server, 'listening')
  } catch {
    serverAvailable = false
    return
  }
  serverAvailable = true

  const address = server.address()
  assert.ok(address && typeof address === 'object')
  baseUrl = `http://127.0.0.1:${address.port}`

  const probe = new Client({
    connectionString: process.env.DATABASE_URL,
    connectionTimeoutMillis: 1500,
  })

  try {
    await probe.connect()
    await probe.query('SELECT 1')
    databaseAvailable = true
  } catch {
    databaseAvailable = false
  } finally {
    await probe.end().catch(() => undefined)
  }

  if (!databaseAvailable) return

  const passwordHash = await argon2.hash(fixturePassword, {
    type: argon2.argon2id,
    memoryCost: 19_456,
    timeCost: 2,
    parallelism: 1,
    hashLength: 32,
  })
  fixtureUser = await prisma.user.create({
    data: { name: 'Solicitante de prueba', email: fixtureEmail, passwordHash, role: UserRole.REQUESTER },
  })
  createdUserIds.push(fixtureUser.id)
  technicianUser = await prisma.user.create({
    data: { name: 'Técnico de prueba', email: technicianEmail, passwordHash, role: UserRole.TECHNICIAN },
  })
  createdUserIds.push(technicianUser.id)
  secondTechnicianUser = await prisma.user.create({
    data: { name: 'Segundo técnico de prueba', email: secondTechnicianEmail, passwordHash, role: UserRole.TECHNICIAN },
  })
  createdUserIds.push(secondTechnicianUser.id)
  adminUser = await prisma.user.create({
    data: { name: 'Administrador de prueba', email: adminEmail, passwordHash, role: UserRole.ADMIN },
  })
  createdUserIds.push(adminUser.id)

  for (const [role, email] of [
    [UserRole.REQUESTER, fixtureEmail],
    [UserRole.TECHNICIAN, technicianEmail],
    [`${UserRole.TECHNICIAN}-SECOND`, secondTechnicianEmail],
    [UserRole.ADMIN, adminEmail],
  ]) {
    const loginResponse = await loginAs(email, fixturePassword)
    assert.equal(loginResponse.status, 200)
    sessionsByRole[role] = sessionContext(loginResponse)
  }
})

after(async () => {
  try {
    if (databaseAvailable && createdTicketIds.length > 0) {
      await prisma.ticket.deleteMany({
        where: { id: { in: createdTicketIds } },
      })
    }
    if (databaseAvailable && createdUserIds.length > 0) {
      await prisma.userActivity.deleteMany({
        where: {
          OR: [
            { actorUserId: { in: createdUserIds } },
            { subjectUserId: { in: createdUserIds } },
          ],
        },
      })
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } })
    }
  } finally {
    await prisma.$disconnect()
    if (server?.listening) {
      await new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()))
      })
    }
  }
})

function cookiePair(cookies, name) {
  const cookie = cookies.find((value) => value.startsWith(`${name}=`))
  assert.ok(cookie, `No se encontró la cookie ${name}.`)
  return cookie.split(';', 1)[0]
}

function cookieValue(pair) {
  return pair.slice(pair.indexOf('=') + 1)
}

function sessionContext(response) {
  const cookies = response.headers.getSetCookie()
  const sessionName = process.env.NODE_ENV === 'production' ? '__Host-nexodesk_session' : 'nexodesk_session'
  const csrfName = process.env.NODE_ENV === 'production' ? '__Host-nexodesk_csrf' : 'nexodesk_csrf'
  const session = cookiePair(cookies, sessionName)
  const csrf = cookiePair(cookies, csrfName)
  return {
    cookie: `${session}; ${csrf}`,
    csrfToken: cookieValue(csrf),
    headers: (extra = {}) => ({
      origin: 'http://localhost:5173',
      cookie: `${session}; ${csrf}`,
      'x-csrf-token': cookieValue(csrf),
      ...extra,
    }),
  }
}

async function loginAs(email, password, extraFields = {}) {
  return fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: 'http://localhost:5173' },
    body: JSON.stringify({ email, password, ...extraFields }),
  })
}

function sessionHeaders({ role = UserRole.REQUESTER, csrf = true, ...headers } = {}) {
  const session = sessionsByRole[role]
  return {
    origin: 'http://localhost:5173',
    cookie: session?.cookie ?? '',
    ...(csrf ? { 'x-csrf-token': session?.csrfToken ?? '' } : {}),
    ...headers,
  }
}

async function postTicket(body, { authenticated = true, csrf = true, role = UserRole.REQUESTER } = {}) {
  return fetch(`${baseUrl}/api/tickets`, {
    method: 'POST',
    headers: authenticated
      ? sessionHeaders({ role, csrf, 'content-type': 'application/json' })
      : { 'content-type': 'application/json', origin: 'http://localhost:5173' },
    body: JSON.stringify(body),
  })
}

async function patchTicketStatus(code, status, role = UserRole.TECHNICIAN) {
  return fetch(`${baseUrl}/api/tickets/${encodeURIComponent(code)}/status`, {
    method: 'PATCH',
    headers: sessionHeaders({ role, 'content-type': 'application/json' }),
    body: JSON.stringify({ status }),
  })
}

async function patchTicketField(code, field, body, role = UserRole.TECHNICIAN) {
  return fetch(`${baseUrl}/api/tickets/${encodeURIComponent(code)}/${field}`, {
    method: 'PATCH',
    headers: sessionHeaders({ role, 'content-type': 'application/json' }),
    body: JSON.stringify(body),
  })
}

async function patchTicketAssignment(code, technicianId, { role = UserRole.ADMIN, csrf = true } = {}) {
  return fetch(`${baseUrl}/api/tickets/${encodeURIComponent(code)}/assignment`, {
    method: 'PATCH',
    headers: sessionHeaders({ role, csrf, 'content-type': 'application/json' }),
    body: JSON.stringify({ technicianId }),
  })
}

async function patchUser(id, body, { role = UserRole.ADMIN, csrf = true } = {}) {
  return fetch(`${baseUrl}/api/users/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: sessionHeaders({ role, csrf, 'content-type': 'application/json' }),
    body: JSON.stringify(body),
  })
}

async function getTickets(role = UserRole.REQUESTER) {
  return fetch(`${baseUrl}/api/tickets`, { headers: sessionHeaders({ role, csrf: false }) })
}

async function getTicket(code, role = UserRole.REQUESTER) {
  return fetch(`${baseUrl}/api/tickets/${encodeURIComponent(code)}`, {
    headers: sessionHeaders({ role, csrf: false }),
  })
}

function canRunDatabaseTest(context) {
  if (!serverAvailable) {
    context.skip('El entorno no permite abrir un puerto local para pruebas HTTP.')
    return false
  }

  if (!databaseAvailable) {
    context.skip('PostgreSQL configurado en DATABASE_URL no está disponible.')
    return false
  }

  return true
}

test('la validación de usuarios admite roles existentes y protege al último administrador', () => {
  const created = validateCreateUserInput({
    name: '  Ana Técnica  ',
    email: ' ANA@example.test ',
    password: 'Una-Contraseña-Larga-2026',
    role: 'TECHNICIAN',
  })
  assert.equal(created.valid, true)
  assert.deepEqual(created.value, {
    name: 'Ana Técnica',
    email: 'ana@example.test',
    password: 'Una-Contraseña-Larga-2026',
    role: 'TECHNICIAN',
  })
  assert.equal(validateCreateUserInput({ name: 'Ana', email: 'ana@example.test', password: 'Una-Contraseña-Larga-2026', role: 'OWNER' }).valid, false)
  assert.equal(validateCreateUserInput({ name: 'Ana', email: 'ana@example.test', password: 'corta', role: 'REQUESTER' }).valid, false)
  assert.deepEqual(validateUpdateUserInput({ isActive: false }), { valid: true, value: { isActive: false } })
  assert.equal(validateUpdateUserInput({ role: 'OWNER' }).valid, false)
  assert.equal(wouldRemoveLastActiveAdmin(1, UserRole.ADMIN, true, UserRole.ADMIN, false), true)
  assert.equal(wouldRemoveLastActiveAdmin(1, UserRole.ADMIN, true, UserRole.TECHNICIAN, true), true)
  assert.equal(wouldRemoveLastActiveAdmin(2, UserRole.ADMIN, true, UserRole.ADMIN, false), false)
  assert.equal(wouldRemoveLastActiveAdmin(1, UserRole.TECHNICIAN, true, UserRole.ADMIN, false), false)
})

test('GET /api/health sigue respondiendo correctamente', async (context) => {
  if (!serverAvailable) {
    context.skip('El entorno no permite abrir un puerto local para pruebas HTTP.')
    return
  }

  const response = await fetch(`${baseUrl}/api/health`)
  const body = await response.json()

  assert.equal(response.status, 200)
  assert.equal(body.status, 'ok')
  assert.equal(body.service, 'nexodesk-api')
  assert.ok(Number.isFinite(Date.parse(body.timestamp)))
})

test('login correcto crea una sesión cuyo token no se guarda en claro', async (context) => {
  if (!canRunDatabaseTest(context)) return

  const response = await loginAs(fixtureEmail, fixturePassword)
  const body = await response.json()
  const cookies = response.headers.getSetCookie()
  assert.equal(response.status, 200)
  assert.equal(body.user.email, fixtureEmail)
  assert.equal(body.user.role, 'REQUESTER')
  assert.equal(typeof body.user.passwordHash, 'undefined')
  assert.match(body.csrfToken, /^[A-Za-z0-9_-]{43}$/)

  const sessionSetCookie = cookies.find((cookie) => cookie.startsWith(`${process.env.NODE_ENV === 'production' ? '__Host-nexodesk_session' : 'nexodesk_session'}=`))
  const csrfSetCookie = cookies.find((cookie) => cookie.startsWith(`${process.env.NODE_ENV === 'production' ? '__Host-nexodesk_csrf' : 'nexodesk_csrf'}=`))
  assert.ok(sessionSetCookie && csrfSetCookie)
  assert.match(sessionSetCookie, /HttpOnly/i)
  assert.match(sessionSetCookie, /SameSite=Lax/i)
  assert.match(sessionSetCookie, /Max-Age=1209600/i)
  assert.match(csrfSetCookie, /HttpOnly/i)

  const session = sessionContext(response)
  const token = cookieValue(session.cookie.split('; ', 1)[0])
  const persisted = await prisma.session.findUnique({
    where: { tokenHash: createHash('sha256').update(token).digest('hex') },
  })
  assert.ok(persisted)
  assert.notEqual(persisted.tokenHash, token)
  assert.equal(persisted.csrfTokenHash, createHash('sha256').update(session.csrfToken).digest('hex'))

  const meResponse = await fetch(`${baseUrl}/api/auth/me`, { headers: session.headers() })
  const me = await meResponse.json()
  assert.equal(meResponse.status, 200)
  assert.equal(meResponse.headers.get('cache-control'), 'no-store')
  assert.equal(me.user.id, fixtureUser.id)
  assert.equal(me.csrfToken, session.csrfToken)
})

test('el rol se toma de la cuenta y no puede elevarse desde el cliente', async (context) => {
  if (!canRunDatabaseTest(context)) return

  const spoofedLogin = await loginAs(fixtureEmail, fixturePassword, { role: 'ADMIN' })
  const loginBody = await spoofedLogin.json()
  assert.equal(spoofedLogin.status, 200)
  assert.equal(loginBody.user.role, 'REQUESTER')

  const spoofedTicket = await postTicket({
    title: 'Intento de elevación',
    description: 'El rol del cuerpo no debe cambiar permisos.',
    role: 'ADMIN',
  })
  assert.equal(spoofedTicket.status, 400)

  const meResponse = await fetch(`${baseUrl}/api/auth/me`, {
    headers: sessionHeaders({ csrf: false }),
  })
  const me = await meResponse.json()
  assert.equal(me.user.role, 'REQUESTER')
})

test('credenciales incorrectas usan el mismo mensaje genérico', async (context) => {
  if (!canRunDatabaseTest(context)) return

  const wrongPassword = await loginAs(fixtureEmail, `${fixturePassword}incorrecta`)
  const wrongBody = await wrongPassword.json()
  const unknownEmail = await loginAs('inexistente@example.test', fixturePassword)
  const unknownBody = await unknownEmail.json()

  assert.equal(wrongPassword.status, 401)
  assert.equal(unknownEmail.status, 401)
  assert.equal(wrongBody.error, 'Correo o contraseña incorrectos.')
  assert.deepEqual(unknownBody, wrongBody)
})

test('usuario inactivo no puede iniciar sesión y pierde acceso si se desactiva', async (context) => {
  if (!canRunDatabaseTest(context)) return

  const passwordHash = await argon2.hash(fixturePassword, {
    type: argon2.argon2id,
    memoryCost: 19_456,
    timeCost: 2,
    parallelism: 1,
    hashLength: 32,
  })
  const inactiveEmail = `inactive-${randomUUID()}@example.test`
  const inactiveUser = await prisma.user.create({
    data: { name: 'Usuario inactivo', email: inactiveEmail, passwordHash, isActive: false },
  })
  createdUserIds.push(inactiveUser.id)
  const blockedLogin = await loginAs(inactiveEmail, fixturePassword)
  assert.equal(blockedLogin.status, 401)
  assert.equal((await blockedLogin.json()).error, 'Correo o contraseña incorrectos.')

  const activeEmail = `deactivated-${randomUUID()}@example.test`
  const activeUser = await prisma.user.create({
    data: { name: 'Usuario que se desactiva', email: activeEmail, passwordHash },
  })
  createdUserIds.push(activeUser.id)
  const activeLogin = await loginAs(activeEmail, fixturePassword)
  assert.equal(activeLogin.status, 200)
  const contextForUser = sessionContext(activeLogin)
  await prisma.user.update({ where: { id: activeUser.id }, data: { isActive: false } })
  const blockedMe = await fetch(`${baseUrl}/api/auth/me`, { headers: contextForUser.headers() })
  assert.equal(blockedMe.status, 401)
})

test('endpoints de tickets exigen sesión y token CSRF para escritura', async (context) => {
  if (!canRunDatabaseTest(context)) return

  const unauthenticatedList = await fetch(`${baseUrl}/api/tickets`)
  assert.equal(unauthenticatedList.status, 401)

  const unauthenticatedCreate = await postTicket({ title: 'Prueba', description: 'Prueba' }, { authenticated: false })
  assert.equal(unauthenticatedCreate.status, 401)

  const missingCsrf = await postTicket(
    { title: 'Prueba', description: 'Prueba' },
    { csrf: false },
  )
  assert.equal(missingCsrf.status, 403)

  const invalidCsrf = await fetch(`${baseUrl}/api/tickets`, {
    method: 'POST',
    headers: sessionHeaders({ 'content-type': 'application/json', 'x-csrf-token': 'A'.repeat(43) }),
    body: JSON.stringify({ title: 'Prueba', description: 'Prueba' }),
  })
  assert.equal(invalidCsrf.status, 403)

  const untrustedOrigin = await fetch(`${baseUrl}/api/tickets`, {
    method: 'POST',
    headers: sessionHeaders({
      'content-type': 'application/json',
      origin: 'https://no-confiable.example',
    }),
    body: JSON.stringify({ title: 'Prueba', description: 'Prueba' }),
  })
  assert.equal(untrustedOrigin.status, 403)
})

test('logout revoca la sesión y elimina las cookies', async (context) => {
  if (!canRunDatabaseTest(context)) return

  const loginResponse = await loginAs(fixtureEmail, fixturePassword)
  assert.equal(loginResponse.status, 200)
  const contextForLogout = sessionContext(loginResponse)
  const response = await fetch(`${baseUrl}/api/auth/logout`, {
    method: 'POST',
    headers: contextForLogout.headers(),
  })
  assert.equal(response.status, 204)
  const clearedCookies = response.headers.getSetCookie()
  assert.equal(clearedCookies.length, 2)
  assert.ok(clearedCookies.every((cookie) => /Expires=Thu, 01 Jan 1970 00:00:00 GMT/i.test(cookie)))

  const meAfterLogout = await fetch(`${baseUrl}/api/auth/me`, {
    headers: { cookie: contextForLogout.cookie },
  })
  assert.equal(meAfterLogout.status, 401)
})

test('POST /api/tickets rechaza un título ausente', async (context) => {
  if (!canRunDatabaseTest(context)) return

  const response = await postTicket({ description: 'Detalle del problema' })
  assert.equal(response.status, 400)
})

test('POST /api/tickets rechaza una prioridad inválida', async (context) => {
  if (!canRunDatabaseTest(context)) return

  const response = await postTicket({
    title: 'Error de acceso',
    description: 'No permite iniciar sesión.',
    priority: 'CRITICAL',
  })
  assert.equal(response.status, 400)
})

test('POST /api/tickets no acepta campos administrados por el servidor', async (context) => {
  if (!canRunDatabaseTest(context)) return

  const response = await postTicket({
    title: 'Error de acceso',
    description: 'No permite iniciar sesión.',
    code: 'NX-000001',
  })
  assert.equal(response.status, 400)
})

test('POST crea el ticket y PostgreSQL lo conserva; GET lo devuelve', async (context) => {
  if (!canRunDatabaseTest(context)) return

  const response = await postTicket({
    title: ' No puedo conectarme a la VPN ',
    description: ' La conexión falla después de ingresar mis credenciales. ',
    priority: 'HIGH',
  })
  const ticket = await response.json()

  assert.equal(response.status, 201)
  assert.match(ticket.code, /^NX-\d{6,}$/)
  assert.equal(ticket.title, 'No puedo conectarme a la VPN')
  assert.equal(ticket.description, 'La conexión falla después de ingresar mis credenciales.')
  assert.equal(ticket.priority, 'HIGH')
  assert.equal(ticket.solution, null)
  assert.equal(ticket.status, 'OPEN')
  createdTicketIds.push(ticket.id)

  const persisted = await prisma.ticket.findUnique({ where: { id: ticket.id } })
  assert.equal(persisted?.code, ticket.code)
  assert.equal(persisted?.createdById, fixtureUser.id)

  const listResponse = await getTickets()
  const tickets = await listResponse.json()
  assert.equal(listResponse.status, 200)
  assert.ok(Array.isArray(tickets))
  assert.ok(tickets.some((item) => item.id === ticket.id))

  const detailResponse = await getTicket(ticket.code)
  const detail = await detailResponse.json()
  assert.equal(detailResponse.status, 200)
  assert.equal(detail.id, ticket.id)
  assert.equal(detail.code, ticket.code)
  assert.equal(detail.status, ticket.status)
  assert.equal(detail.solution, null)
  assert.equal(detail.updatedAt, ticket.updatedAt)
  assert.deepEqual(
    detail.activities.map(({ fromStatus, toStatus }) => ({ fromStatus, toStatus })),
    [{ fromStatus: null, toStatus: 'OPEN' }],
  )

  const forbiddenTransition = await patchTicketStatus(ticket.code, 'RESOLVED')
  assert.equal(forbiddenTransition.status, 404)

  const requesterStatusChange = await patchTicketStatus(ticket.code, 'IN_PROGRESS', UserRole.REQUESTER)
  assert.equal(requesterStatusChange.status, 403)
  assert.equal((await patchTicketField(ticket.code, 'priority', { priority: 'URGENT' }, UserRole.REQUESTER)).status, 403)
  assert.equal((await patchTicketField(ticket.code, 'solution', { solution: 'Solución no permitida' }, UserRole.REQUESTER)).status, 403)

  const assignmentResponse = await patchTicketAssignment(ticket.code, technicianUser.id)
  assert.equal(assignmentResponse.status, 200)
  const assignmentResult = await assignmentResponse.json()
  assert.equal(assignmentResult.activities.at(-1).type, 'ASSIGNED')
  detail.activities = assignmentResult.activities
  assert.equal((await patchTicketField(ticket.code, 'priority', { priority: 'CRITICAL' })).status, 400)
  assert.equal((await patchTicketField(ticket.code, 'solution', { solution: '   ' })).status, 400)
  const priorityResponse = await patchTicketField(ticket.code, 'priority', { priority: 'URGENT' })
  const priorityTicket = await priorityResponse.json()
  assert.equal(priorityResponse.status, 200)
  assert.equal(priorityTicket.priority, 'URGENT')
  assert.equal(priorityTicket.activities.at(-1).type, 'PRIORITY_CHANGED')
  assert.equal(priorityTicket.activities.at(-1).fromPriority, 'HIGH')
  assert.equal(priorityTicket.activities.at(-1).toPriority, 'URGENT')
  assert.equal(priorityTicket.activities.at(-1).actor.id, technicianUser.id)
  const solutionResponse = await patchTicketField(ticket.code, 'solution', { solution: 'Se restableció el perfil de VPN y se validó el acceso.' })
  const solvedTicket = await solutionResponse.json()
  assert.equal(solutionResponse.status, 200)
  assert.equal(solvedTicket.solution, 'Se restableció el perfil de VPN y se validó el acceso.')
  assert.equal(solvedTicket.activities.at(-1).type, 'SOLUTION_UPDATED')
  assert.equal(solvedTicket.activities.at(-1).fromSolution, null)
  assert.equal(solvedTicket.activities.at(-1).actor.id, technicianUser.id)
  const requesterDetail = await getTicket(ticket.code, UserRole.REQUESTER)
  assert.equal((await requesterDetail.json()).solution, solvedTicket.solution)
  const invalidStatus = await patchTicketStatus(ticket.code, 'WAITING')
  assert.equal(invalidStatus.status, 400)
  let previousStatus = 'OPEN'

  for (const status of ['IN_PROGRESS', 'RESOLVED', 'IN_PROGRESS']) {
    const changeResponse = await patchTicketStatus(ticket.code, status)
    const changedTicket = await changeResponse.json()
    assert.equal(changeResponse.status, 200)
    assert.equal(changedTicket.status, status)
    assert.equal(changedTicket.activities.at(-1).toStatus, status)
    assert.equal(changedTicket.activities.at(-1).fromStatus, previousStatus)
    previousStatus = status
    detail.activities = changedTicket.activities
  }

  const activityRows = await prisma.ticketActivity.findMany({
    where: { ticketId: ticket.id },
    orderBy: { createdAt: 'asc' },
  })
  assert.equal(activityRows[0].actorUserId, fixtureUser.id)
  assert.equal(activityRows[1].type, 'ASSIGNED')
  assert.equal(activityRows[1].actorUserId, adminUser.id)
  assert.ok(activityRows.slice(2).every(({ actorUserId }) => actorUserId === technicianUser.id))
  assert.deepEqual(
    activityRows.filter(({ type }) => type === 'STATUS_CHANGED').map(({ fromStatus, toStatus }) => ({ fromStatus, toStatus })),
    [
      { fromStatus: 'OPEN', toStatus: 'IN_PROGRESS' },
      { fromStatus: 'IN_PROGRESS', toStatus: 'RESOLVED' },
      { fromStatus: 'RESOLVED', toStatus: 'IN_PROGRESS' },
    ],
  )
})

test('solicitante solo ve sus tickets y el técnico solo ve tickets asignados', async (context) => {
  if (!canRunDatabaseTest(context)) return

  const ownResponse = await postTicket({
    title: 'Ticket propio para autorización',
    description: 'Debe ser visible únicamente al solicitante mientras esté sin asignar.',
  })
  const ownTicket = await ownResponse.json()
  assert.equal(ownResponse.status, 201)
  createdTicketIds.push(ownTicket.id)

  const otherResponse = await postTicket({
    title: 'Ticket de otro usuario',
    description: 'El solicitante no debe verlo.',
  }, { role: UserRole.ADMIN })
  const otherTicket = await otherResponse.json()
  assert.equal(otherResponse.status, 201)
  createdTicketIds.push(otherTicket.id)

  const requesterListResponse = await getTickets(UserRole.REQUESTER)
  const requesterTickets = await requesterListResponse.json()
  assert.equal(requesterListResponse.status, 200)
  assert.ok(requesterTickets.some((ticket) => ticket.id === ownTicket.id))
  assert.ok(!requesterTickets.some((ticket) => ticket.id === otherTicket.id))
  assert.equal((await getTicket(otherTicket.code, UserRole.REQUESTER)).status, 404)

  const technicianListResponse = await getTickets(UserRole.TECHNICIAN)
  const technicianTickets = await technicianListResponse.json()
  assert.equal(technicianListResponse.status, 200)
  assert.ok(!technicianTickets.some((ticket) => ticket.id === ownTicket.id))
  assert.ok(!technicianTickets.some((ticket) => ticket.id === otherTicket.id))
  const technicianDetailResponse = await getTicket(ownTicket.code, UserRole.TECHNICIAN)
  assert.equal(technicianDetailResponse.status, 404)

  const technicianChange = await patchTicketStatus(ownTicket.code, 'IN_PROGRESS')
  assert.equal(technicianChange.status, 404)
  assert.equal((await prisma.ticket.findUnique({ where: { id: ownTicket.id } }))?.status, 'OPEN')

  const technicianCreate = await postTicket({
    title: 'Técnico sin permiso de creación',
    description: 'La API debe rechazarlo.',
  }, { role: UserRole.TECHNICIAN })
  assert.equal(technicianCreate.status, 403)

  const userAdministration = await fetch(`${baseUrl}/api/users`, {
    method: 'POST',
    headers: sessionHeaders({ role: UserRole.TECHNICIAN, 'content-type': 'application/json' }),
    body: JSON.stringify({ name: 'No debe crearse', email: `blocked-${randomUUID()}@example.test` }),
  })
  assert.equal(userAdministration.status, 403)

  const adminListResponse = await getTickets(UserRole.ADMIN)
  const adminTickets = await adminListResponse.json()
  assert.ok(adminTickets.some((ticket) => ticket.id === ownTicket.id))
  assert.ok(adminTickets.some((ticket) => ticket.id === otherTicket.id))

  const assignment = await patchTicketAssignment(ownTicket.code, technicianUser.id)
  assert.equal(assignment.status, 200)
  const assignedListResponse = await getTickets(UserRole.TECHNICIAN)
  const assignedTickets = await assignedListResponse.json()
  assert.ok(assignedTickets.some((ticket) => ticket.id === ownTicket.id))
  assert.ok(!assignedTickets.some((ticket) => ticket.id === otherTicket.id))
  assert.equal((await getTicket(ownTicket.code, UserRole.TECHNICIAN)).status, 200)
})

test('las listas de solicitante, administrador y pendientes incluyen más de 50 tickets', async (context) => {
  if (!canRunDatabaseTest(context)) return

  const batch = randomUUID().replaceAll('-', '').slice(0, 8)
  const tickets = Array.from({ length: 55 }, (_, index) => ({
    code: `NX-${batch}-${String(index).padStart(2, '0')}`,
    title: `Ticket de listado ${index}`,
    description: 'Verifica que las listas devuelven todos los resultados.',
    createdById: fixtureUser.id,
  }))
  await prisma.ticket.createMany({ data: tickets })
  const createdTickets = await prisma.ticket.findMany({
    where: { code: { in: tickets.map(({ code }) => code) } },
    select: { id: true, code: true },
  })
  createdTicketIds.push(...createdTickets.map(({ id }) => id))
  assert.equal(createdTickets.length, 55)
  const createdCodes = new Set(tickets.map(({ code }) => code))

  const requesterTickets = await (await getTickets(UserRole.REQUESTER)).json()
  const adminTickets = await (await getTickets(UserRole.ADMIN)).json()
  const pendingTickets = await (await fetch(`${baseUrl}/api/tickets/unassigned`, {
    headers: sessionHeaders({ role: UserRole.ADMIN, csrf: false }),
  })).json()

  assert.equal(requesterTickets.filter(({ code }) => createdCodes.has(code)).length, 55)
  assert.equal(adminTickets.filter(({ code }) => createdCodes.has(code)).length, 55)
  assert.equal(pendingTickets.filter(({ code }) => createdCodes.has(code)).length, 55)
})

test('las operaciones de usuarios exigen sesión ADMIN y CSRF en las escrituras', async (context) => {
  if (!canRunDatabaseTest(context)) return

  assert.equal((await fetch(`${baseUrl}/api/users`)).status, 401)
  assert.equal((await fetch(`${baseUrl}/api/users`, {
    headers: sessionHeaders({ role: UserRole.REQUESTER, csrf: false }),
  })).status, 403)
  assert.equal((await fetch(`${baseUrl}/api/users`, {
    headers: sessionHeaders({ role: UserRole.TECHNICIAN, csrf: false }),
  })).status, 403)
  for (const role of [UserRole.REQUESTER, UserRole.TECHNICIAN]) {
    const blockedCreate = await fetch(`${baseUrl}/api/users`, {
      method: 'POST',
      headers: sessionHeaders({ role, 'content-type': 'application/json' }),
      body: JSON.stringify({ name: 'No debe crearse', email: `blocked-${randomUUID()}@example.test`, password: fixturePassword }),
    })
    assert.equal(blockedCreate.status, 403)
    assert.equal((await patchUser(fixtureUser.id, { isActive: false }, { role })).status, 403)
  }
  for (const role of [UserRole.REQUESTER, UserRole.TECHNICIAN, UserRole.ADMIN]) {
    const forbiddenPasswordEndpoint = await fetch(`${baseUrl}/api/users/${fixtureUser.id}/password`, {
      method: 'POST',
      headers: sessionHeaders({ role, 'content-type': 'application/json' }),
      body: JSON.stringify({ password: fixturePassword }),
    })
    assert.equal(forbiddenPasswordEndpoint.status, 404)
  }
  const forbiddenDelete = await fetch(`${baseUrl}/api/users/${adminUser.id}`, {
    method: 'DELETE',
    headers: sessionHeaders({ role: UserRole.ADMIN }),
  })
  assert.equal(forbiddenDelete.status, 404)

  const missingCsrf = await fetch(`${baseUrl}/api/users`, {
    method: 'POST',
    headers: sessionHeaders({ role: UserRole.ADMIN, csrf: false, 'content-type': 'application/json' }),
    body: JSON.stringify({ name: 'No crear', email: `blocked-${randomUUID()}@example.test`, password: fixturePassword }),
  })
  assert.equal(missingCsrf.status, 403)

  const adminList = await fetch(`${baseUrl}/api/users`, {
    headers: sessionHeaders({ role: UserRole.ADMIN, csrf: false }),
  })
  const users = await adminList.json()
  assert.equal(adminList.status, 200)
  assert.ok(users.some((user) => user.id === fixtureUser.id))
  assert.ok(users.every((user) => typeof user.passwordHash === 'undefined' && typeof user.tokenHash === 'undefined'))
})

test('ADMIN crea usuarios, cambia roles, activa y desactiva sin borrar el historial', async (context) => {
  if (!canRunDatabaseTest(context)) return

  const selfDeactivate = await patchUser(adminUser.id, { isActive: false })
  assert.equal(selfDeactivate.status, 409)
  assert.match((await selfDeactivate.json()).error, /No puedes desactivar tu propia cuenta/)
  assert.equal((await prisma.user.findUnique({ where: { id: adminUser.id } }))?.isActive, true)

  const password = 'Clave-temporal-para-usuario-2026!'
  const email = `managed-${randomUUID()}@example.test`
  const createResponse = await fetch(`${baseUrl}/api/users`, {
    method: 'POST',
    headers: sessionHeaders({ role: UserRole.ADMIN, 'content-type': 'application/json' }),
    body: JSON.stringify({ name: 'Usuario administrado', email, password, role: UserRole.REQUESTER }),
  })
  const created = await createResponse.json()
  assert.equal(createResponse.status, 201)
  createdUserIds.push(created.id)
  assert.equal(created.email, email)
  assert.equal(created.role, UserRole.REQUESTER)
  assert.equal(created.isActive, true)
  assert.equal(typeof created.passwordHash, 'undefined')
  assert.equal(typeof created.tokenHash, 'undefined')
  assert.equal(typeof created.csrfToken, 'undefined')
  assert.ok(!JSON.stringify(created).includes(password))

  const storedUser = await prisma.user.findUnique({ where: { id: created.id } })
  assert.ok(storedUser?.passwordHash)
  assert.notEqual(storedUser.passwordHash, password)
  assert.equal(await argon2.verify(storedUser.passwordHash, password), true)

  const creationEvent = await prisma.userActivity.findFirst({ where: { subjectUserId: created.id } })
  assert.equal(creationEvent?.type, 'CREATED')
  assert.equal(creationEvent?.actorUserId, adminUser.id)

  const duplicate = await fetch(`${baseUrl}/api/users`, {
    method: 'POST',
    headers: sessionHeaders({ role: UserRole.ADMIN, 'content-type': 'application/json' }),
    body: JSON.stringify({ name: 'Duplicado', email, password, role: UserRole.TECHNICIAN }),
  })
  assert.equal(duplicate.status, 409)

  const invalidCreate = await fetch(`${baseUrl}/api/users`, {
    method: 'POST',
    headers: sessionHeaders({ role: UserRole.ADMIN, 'content-type': 'application/json' }),
    body: JSON.stringify({ name: 'No permitido', email: `invalid-${randomUUID()}@example.test`, password, role: 'OWNER' }),
  })
  assert.equal(invalidCreate.status, 400)

  const roleChange = await patchUser(created.id, { role: UserRole.TECHNICIAN })
  assert.equal(roleChange.status, 200)
  assert.equal((await roleChange.json()).role, UserRole.TECHNICIAN)

  const editedEmail = `managed-edited-${randomUUID()}@example.test`
  const basicEdit = await patchUser(created.id, { name: 'Usuario actualizado', email: editedEmail })
  const editedUser = await basicEdit.json()
  assert.equal(basicEdit.status, 200)
  assert.equal(editedUser.name, 'Usuario actualizado')
  assert.equal(editedUser.email, editedEmail)
  assert.equal(typeof editedUser.passwordHash, 'undefined')
  const duplicateProfileEmail = await patchUser(created.id, { email: adminEmail })
  assert.equal(duplicateProfileEmail.status, 409)
  assert.equal((await prisma.user.findUnique({ where: { id: created.id } }))?.email, editedEmail)

  const loginResponse = await loginAs(editedEmail, password)
  assert.equal(loginResponse.status, 200)
  const userSession = sessionContext(loginResponse)
  const sessionToken = cookieValue(userSession.cookie.split('; ', 1)[0])
  const tokenHash = createHash('sha256').update(sessionToken).digest('hex')

  const deactivate = await patchUser(created.id, { isActive: false })
  assert.equal(deactivate.status, 200)
  assert.equal((await deactivate.json()).isActive, false)
  const revokedSession = await prisma.session.findUnique({ where: { tokenHash } })
  assert.ok(revokedSession?.revokedAt)
  const blockedSession = await fetch(`${baseUrl}/api/auth/me`, { headers: userSession.headers() })
  assert.equal(blockedSession.status, 401)

  const activate = await patchUser(created.id, { isActive: true })
  assert.equal(activate.status, 200)
  assert.equal((await activate.json()).isActive, true)

  const passwordBeforeAdminAttempt = (await prisma.user.findUnique({ where: { id: created.id } }))?.passwordHash
  const forbiddenPasswordReset = await fetch(`${baseUrl}/api/users/${created.id}/password`, {
    method: 'POST',
    headers: sessionHeaders({ role: UserRole.ADMIN, 'content-type': 'application/json' }),
    body: JSON.stringify({ password: 'Nueva-clave-administrada-2026!' }),
  })
  assert.equal(forbiddenPasswordReset.status, 404)
  const storedAfterReset = await prisma.user.findUnique({ where: { id: created.id } })
  assert.equal(storedAfterReset?.passwordHash, passwordBeforeAdminAttempt)
  assert.equal((await loginAs(editedEmail, password)).status, 200)
  assert.equal((await loginAs(editedEmail, 'Nueva-clave-administrada-2026!')).status, 401)

  const historyResponse = await fetch(`${baseUrl}/api/users/${created.id}/activity`, {
    headers: sessionHeaders({ role: UserRole.ADMIN, csrf: false }),
  })
  const history = await historyResponse.json()
  assert.equal(historyResponse.status, 200)
  assert.deepEqual(
    new Set(history.map((event) => event.type)),
    new Set(['CREATED', 'ROLE_CHANGED', 'PROFILE_UPDATED', 'DEACTIVATED', 'ACTIVATED']),
  )
  assert.ok(history.every((event) => event.actor.id === adminUser.id))
  const profileEvent = history.find((event) => event.type === 'PROFILE_UPDATED')
  assert.equal(profileEvent.fromName, created.name)
  assert.equal(profileEvent.toName, 'Usuario actualizado')
  assert.equal(profileEvent.fromEmail, created.email)
  assert.equal(profileEvent.toEmail, editedEmail)
  assert.ok(!JSON.stringify(history).includes('$argon2'))

  const noOpEdit = await patchUser(created.id, { name: 'Usuario actualizado' })
  assert.equal(noOpEdit.status, 200)
  const profileEventsAfterNoOp = await prisma.userActivity.count({
    where: { subjectUserId: created.id, type: 'PROFILE_UPDATED' },
  })
  assert.equal(profileEventsAfterNoOp, 1, 'una edición sin cambios no debe registrar actividad')
})

test('asignación valida al técnico, actualiza la visibilidad y se limpia al desactivarlo', async (context) => {
  if (!canRunDatabaseTest(context)) return

  const ticketResponse = await postTicket({
    title: 'Ticket para asignación',
    description: 'La asignación debe persistir y conservar su historial.',
  })
  const ticket = await ticketResponse.json()
  assert.equal(ticketResponse.status, 201)
  createdTicketIds.push(ticket.id)

  const unassignedForAdmin = await fetch(`${baseUrl}/api/tickets/unassigned`, {
    headers: sessionHeaders({ role: UserRole.ADMIN, csrf: false }),
  })
  assert.equal(unassignedForAdmin.status, 200)
  assert.ok((await unassignedForAdmin.json()).some((row) => row.id === ticket.id))
  assert.equal((await fetch(`${baseUrl}/api/tickets/unassigned`, {
    headers: sessionHeaders({ role: UserRole.TECHNICIAN, csrf: false }),
  })).status, 403)
  assert.equal((await fetch(`${baseUrl}/api/tickets/unassigned`, {
    headers: sessionHeaders({ role: UserRole.REQUESTER, csrf: false }),
  })).status, 403)

  const workloadBeforeResponse = await fetch(`${baseUrl}/api/tickets/workload`, {
    headers: sessionHeaders({ role: UserRole.ADMIN, csrf: false }),
  })
  assert.equal(workloadBeforeResponse.status, 200)
  const workloadBefore = await workloadBeforeResponse.json()
  const initialTechnicianLoad = workloadBefore.find((row) => row.id === technicianUser.id)
  assert.ok(initialTechnicianLoad)
  assert.equal((await fetch(`${baseUrl}/api/tickets/workload`, {
    headers: sessionHeaders({ role: UserRole.TECHNICIAN, csrf: false }),
  })).status, 403)
  assert.equal((await fetch(`${baseUrl}/api/tickets/workload`, {
    headers: sessionHeaders({ role: UserRole.REQUESTER, csrf: false }),
  })).status, 403)

  assert.equal((await patchTicketAssignment(ticket.code, 'not-a-uuid')).status, 400)
  assert.equal((await patchTicketAssignment(ticket.code, fixtureUser.id)).status, 400)
  assert.equal((await patchTicketAssignment(ticket.code, randomUUID())).status, 404)
  assert.equal((await patchTicketAssignment(ticket.code, technicianUser.id, { role: UserRole.TECHNICIAN })).status, 403)
  assert.equal((await patchTicketAssignment(ticket.code, technicianUser.id, { csrf: false })).status, 403)

  const inactiveTechnician = await prisma.user.create({
    data: {
      name: 'Técnico inactivo de prueba',
      email: `inactive-tech-${randomUUID()}@example.test`,
      role: UserRole.TECHNICIAN,
      isActive: false,
    },
  })
  createdUserIds.push(inactiveTechnician.id)
  assert.equal((await patchTicketAssignment(ticket.code, inactiveTechnician.id)).status, 400)

  const password = 'Clave-de-tecnico-temporal-2026!'
  const createTechnician = await fetch(`${baseUrl}/api/users`, {
    method: 'POST',
    headers: sessionHeaders({ role: UserRole.ADMIN, 'content-type': 'application/json' }),
    body: JSON.stringify({
      name: 'Técnico temporal',
      email: `assigned-tech-${randomUUID()}@example.test`,
      password,
      role: UserRole.TECHNICIAN,
    }),
  })
  const assignedTechnician = await createTechnician.json()
  assert.equal(createTechnician.status, 201)
  createdUserIds.push(assignedTechnician.id)
  const technicianLogin = await loginAs(assignedTechnician.email, password)
  assert.equal(technicianLogin.status, 200)
  const assignedTechnicianSession = sessionContext(technicianLogin)

  const assignment = await patchTicketAssignment(ticket.code, assignedTechnician.id)
  const assignedTicket = await assignment.json()
  assert.equal(assignment.status, 200)
  assert.equal(assignedTicket.assignedTechnician.id, assignedTechnician.id)
  assert.equal(assignedTicket.assignedTechnician.name, assignedTechnician.name)
  assert.equal(assignedTicket.activities.at(-1).type, 'ASSIGNED')
  assert.equal(assignedTicket.activities.at(-1).actor.id, adminUser.id)
  assert.equal(assignedTicket.activities.at(-1).fromAssignee, null)
  assert.equal(assignedTicket.activities.at(-1).toAssignee.id, assignedTechnician.id)

  const workloadAfterResponse = await fetch(`${baseUrl}/api/tickets/workload`, {
    headers: sessionHeaders({ role: UserRole.ADMIN, csrf: false }),
  })
  const workloadAfter = await workloadAfterResponse.json()
  const updatedTechnicianLoad = workloadAfter.find((row) => row.id === assignedTechnician.id)
  assert.equal(updatedTechnicianLoad.assignedTicketCount, 1)
  assert.equal(updatedTechnicianLoad.activeTicketCount, 1)

  const adminTicketList = await getTickets(UserRole.ADMIN)
  const adminTicketRows = await adminTicketList.json()
  const adminAssignedTicket = adminTicketRows.find((row) => row.id === ticket.id)
  assert.equal(adminAssignedTicket.assignedTechnician.id, assignedTechnician.id)
  const noLongerUnassigned = await fetch(`${baseUrl}/api/tickets/unassigned`, {
    headers: sessionHeaders({ role: UserRole.ADMIN, csrf: false }),
  })
  assert.ok(!(await noLongerUnassigned.json()).some((row) => row.id === ticket.id))

  const assignedDetail = await fetch(`${baseUrl}/api/tickets/${ticket.code}`, {
    headers: assignedTechnicianSession.headers(),
  })
  assert.equal(assignedDetail.status, 200)
  const secondTechDetail = await fetch(`${baseUrl}/api/tickets/${ticket.code}`, {
    headers: sessionsByRole[`${UserRole.TECHNICIAN}-SECOND`].headers(),
  })
  assert.equal(secondTechDetail.status, 404)
  const secondTechList = await fetch(`${baseUrl}/api/tickets`, {
    headers: sessionsByRole[`${UserRole.TECHNICIAN}-SECOND`].headers(),
  })
  const secondTechTickets = await secondTechList.json()
  assert.ok(!secondTechTickets.some((row) => row.id === ticket.id))
  assert.equal((await getTicket(ticket.code, UserRole.REQUESTER)).status, 200)

  const reassignResponse = await patchTicketAssignment(ticket.code, technicianUser.id)
  const reassignedTicket = await reassignResponse.json()
  assert.equal(reassignResponse.status, 200)
  assert.equal(reassignedTicket.assignedTechnician.id, technicianUser.id)
  assert.equal(reassignedTicket.activities.at(-1).type, 'ASSIGNED')
  assert.equal(reassignedTicket.activities.at(-1).fromAssignee.id, assignedTechnician.id)
  assert.equal(reassignedTicket.activities.at(-1).toAssignee.id, technicianUser.id)
  assert.equal((await getTicket(ticket.code, UserRole.TECHNICIAN)).status, 200)
  assert.equal((await fetch(`${baseUrl}/api/tickets/${ticket.code}`, {
    headers: assignedTechnicianSession.headers(),
  })).status, 404)

  const manualUnassignment = await patchTicketAssignment(ticket.code, null)
  const unassignedTicket = await manualUnassignment.json()
  assert.equal(manualUnassignment.status, 200)
  assert.equal(unassignedTicket.assignedTechnician, null)
  assert.equal(unassignedTicket.activities.at(-1).type, 'UNASSIGNED')
  assert.equal(unassignedTicket.activities.at(-1).actor.id, adminUser.id)
  assert.equal(unassignedTicket.activities.at(-1).fromAssignee.id, technicianUser.id)
  const unassignedAgain = await fetch(`${baseUrl}/api/tickets/unassigned`, {
    headers: sessionHeaders({ role: UserRole.ADMIN, csrf: false }),
  })
  assert.ok((await unassignedAgain.json()).some((row) => row.id === ticket.id))
  assert.equal((await fetch(`${baseUrl}/api/tickets/${ticket.code}`, {
    headers: sessionsByRole[`${UserRole.TECHNICIAN}-SECOND`].headers(),
  })).status, 404)

  assert.equal((await patchTicketAssignment(ticket.code, assignedTechnician.id)).status, 200)

  const deactivate = await patchUser(assignedTechnician.id, { isActive: false })
  assert.equal(deactivate.status, 200)
  const persistedTicket = await prisma.ticket.findUnique({ where: { id: ticket.id } })
  assert.equal(persistedTicket?.assignedToId, null)
  const activityRows = await prisma.ticketActivity.findMany({
    where: { ticketId: ticket.id },
    orderBy: { createdAt: 'asc' },
  })
  assert.deepEqual(activityRows.map(({ type }) => type), ['CREATED', 'ASSIGNED', 'ASSIGNED', 'UNASSIGNED', 'ASSIGNED', 'UNASSIGNED'])
  assert.equal(activityRows.at(-1)?.actorUserId, adminUser.id)
  assert.ok(await prisma.ticket.findUnique({ where: { id: ticket.id } }))
  const unassignedForTech = await fetch(`${baseUrl}/api/tickets/${ticket.code}`, {
    headers: sessionsByRole[`${UserRole.TECHNICIAN}-SECOND`].headers(),
  })
  assert.equal(unassignedForTech.status, 404)
  const oldSession = await fetch(`${baseUrl}/api/auth/me`, { headers: assignedTechnicianSession.headers() })
  assert.equal(oldSession.status, 401)
})

test('administrador puede consultar tickets históricos sin creador pero no cambiar su estado', async (context) => {
  if (!canRunDatabaseTest(context)) return

  const historical = await prisma.ticket.create({
    data: {
      code: `NX-HIST-${randomUUID().slice(0, 8)}`,
      title: 'Ticket histórico sin creador',
      description: 'Conserva su creador nulo.',
      createdById: null,
    },
    select: { id: true, code: true, createdById: true },
  })
  createdTicketIds.push(historical.id)
  assert.equal(historical.createdById, null)

  const requesterResponse = await getTicket(historical.code, UserRole.REQUESTER)
  const technicianResponse = await getTicket(historical.code, UserRole.TECHNICIAN)
  assert.equal(requesterResponse.status, 404)
  assert.equal(technicianResponse.status, 404)

  const adminResponse = await getTicket(historical.code, UserRole.ADMIN)
  const adminTicket = await adminResponse.json()
  assert.equal(adminResponse.status, 200)
  assert.equal(adminTicket.id, historical.id)

  const adminListResponse = await getTickets(UserRole.ADMIN)
  const adminTickets = await adminListResponse.json()
  assert.ok(adminTickets.some((ticket) => ticket.id === historical.id))

  const technicianListResponse = await getTickets(UserRole.TECHNICIAN)
  const technicianTickets = await technicianListResponse.json()
  assert.ok(!technicianTickets.some((ticket) => ticket.id === historical.id))

  const adminChange = await patchTicketStatus(historical.code, 'IN_PROGRESS', UserRole.ADMIN)
  assert.equal(adminChange.status, 403)
  assert.equal((await prisma.ticket.findUnique({ where: { id: historical.id } }))?.status, 'OPEN')
  assert.equal(await prisma.ticketActivity.count({ where: { ticketId: historical.id, type: 'STATUS_CHANGED' } }), 0)
})

test('GET /api/tickets/:code devuelve 404 cuando el ticket no existe', async (context) => {
  if (!canRunDatabaseTest(context)) return

  const missingCode = `NX-NOT-FOUND-${Date.now()}`
  const response = await getTicket(missingCode)
  const body = await response.json()

  assert.equal(response.status, 404)
  assert.equal(body.error, 'No se encontró el ticket solicitado.')

  const statusResponse = await patchTicketStatus(missingCode, 'IN_PROGRESS')
  assert.equal(statusResponse.status, 404)
})

test('solicitudes concurrentes reciben códigos diferentes', async (context) => {
  if (!canRunDatabaseTest(context)) return

  const payload = (suffix) => ({
    title: `Solicitud concurrente ${suffix}`,
    description: 'Prueba de asignación de códigos.',
  })
  const responses = await Promise.all([
    postTicket(payload('A')),
    postTicket(payload('B')),
  ])
  const tickets = await Promise.all(responses.map((response) => response.json()))

  for (let index = 0; index < responses.length; index += 1) {
    assert.equal(responses[index].status, 201)
    createdTicketIds.push(tickets[index].id)
  }

  assert.notEqual(tickets[0].code, tickets[1].code)
})
