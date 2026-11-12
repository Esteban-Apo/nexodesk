import { ApiError, API_BASE_URL, isRecord, readApiError, SESSION_EXPIRED_EVENT } from './api'
import { getCsrfToken } from './auth'
import type { UserRole } from '../types/auth'

export type ManagedUser = {
  id: string
  name: string
  email: string
  role: UserRole
  isActive: boolean
  createdAt: string
  updatedAt: string
}

export type ManagedUserActivity = {
  id: string
  type: (typeof userActivityTypes)[number]
  fromRole: UserRole | null
  toRole: UserRole | null
  fromIsActive: boolean | null
  toIsActive: boolean | null
  fromName: string | null
  toName: string | null
  fromEmail: string | null
  toEmail: string | null
  createdAt: string
  actor: { id: string; name: string } | null
}

export type CreateManagedUserInput = {
  name: string
  email: string
  password: string
  role: UserRole
}

export type UpdateManagedUserInput = {
  name?: string
  email?: string
  role?: UserRole
  isActive?: boolean
}

const userRoles: readonly UserRole[] = ['ADMIN', 'REQUESTER', 'TECHNICIAN']
const userActivityTypes = [
  'CREATED',
  'ROLE_CHANGED',
  'ACTIVATED',
  'DEACTIVATED',
  'PROFILE_UPDATED',
  'PASSWORD_RESET',
] as const

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === 'string'
}

function isUserRole(value: unknown): value is UserRole {
  return typeof value === 'string' && userRoles.some((role) => role === value)
}

function isNullableRole(value: unknown): value is UserRole | null {
  return value === null || isUserRole(value)
}

function isNullableBoolean(value: unknown): value is boolean | null {
  return value === null || typeof value === 'boolean'
}

function isNullableActor(value: unknown): value is { id: string; name: string } | null {
  return value === null || (
    isRecord(value) && typeof value.id === 'string' && typeof value.name === 'string'
  )
}

function parseManagedUser(value: unknown): ManagedUser {
  if (
    !isRecord(value) ||
    typeof value.id !== 'string' ||
    typeof value.name !== 'string' ||
    typeof value.email !== 'string' ||
    !isUserRole(value.role) ||
    typeof value.isActive !== 'boolean' ||
    typeof value.createdAt !== 'string' ||
    Number.isNaN(Date.parse(value.createdAt)) ||
    typeof value.updatedAt !== 'string' ||
    Number.isNaN(Date.parse(value.updatedAt))
  ) {
    throw new ApiError('La API devolvió un usuario con un formato inesperado.')
  }
  return {
    id: value.id,
    name: value.name,
    email: value.email,
    role: value.role,
    isActive: value.isActive,
    createdAt: value.createdAt,
    updatedAt: value.updatedAt,
  }
}

function parseActivity(value: unknown): ManagedUserActivity {
  if (
    !isRecord(value) ||
    typeof value.id !== 'string' ||
    typeof value.type !== 'string' ||
    !userActivityTypes.some((type) => type === value.type) ||
    !isNullableRole(value.fromRole) ||
    !isNullableRole(value.toRole) ||
    !isNullableBoolean(value.fromIsActive) ||
    !isNullableBoolean(value.toIsActive) ||
    !isNullableString(value.fromName) ||
    !isNullableString(value.toName) ||
    !isNullableString(value.fromEmail) ||
    !isNullableString(value.toEmail) ||
    typeof value.createdAt !== 'string' ||
    Number.isNaN(Date.parse(value.createdAt))
  ) {
    throw new ApiError('La API devolvió actividad de usuario con un formato inesperado.')
  }
  const actor = value.actor
  if (!isNullableActor(actor)) {
    throw new ApiError('La API devolvió actividad de usuario con un formato inesperado.')
  }
  return {
    id: value.id,
    type: value.type as ManagedUserActivity['type'],
    fromRole: value.fromRole,
    toRole: value.toRole,
    fromIsActive: value.fromIsActive,
    toIsActive: value.toIsActive,
    fromName: value.fromName,
    toName: value.toName,
    fromEmail: value.fromEmail,
    toEmail: value.toEmail,
    createdAt: value.createdAt,
    actor: actor === null ? null : { id: actor.id, name: actor.name },
  }
}

async function assertResponse(response: Response): Promise<void> {
  if (response.status === 401 && typeof window !== 'undefined') {
    window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT))
  }
  if (!response.ok) throw await readApiError(response)
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json()
  } catch {
    throw new ApiError('La API devolvió una respuesta JSON inválida.')
  }
}

async function writeUserRequest(path: string, method: 'POST' | 'PATCH', body: unknown, signal?: AbortSignal): Promise<ManagedUser> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method,
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': getCsrfToken() },
    body: JSON.stringify(body),
    signal,
  })
  await assertResponse(response)
  return parseManagedUser(await readJson(response))
}

export async function getUsers(
  filters: { role?: UserRole; active?: boolean } = {},
  signal?: AbortSignal,
): Promise<ManagedUser[]> {
  const query = new URLSearchParams()
  if (filters.role) query.set('role', filters.role)
  if (filters.active !== undefined) query.set('active', String(filters.active))
  const search = query.size > 0 ? `?${query.toString()}` : ''
  const response = await fetch(`${API_BASE_URL}/api/users${search}`, {
    credentials: 'include',
    signal,
  })
  await assertResponse(response)
  const payload = await readJson(response)
  if (!Array.isArray(payload)) throw new ApiError('La API devolvió una lista de usuarios inválida.')
  return payload.map(parseManagedUser)
}

export async function createUser(input: CreateManagedUserInput, signal?: AbortSignal): Promise<ManagedUser> {
  return writeUserRequest('/api/users', 'POST', input, signal)
}

export async function updateUser(
  id: string,
  update: UpdateManagedUserInput,
  signal?: AbortSignal,
): Promise<ManagedUser> {
  return writeUserRequest(`/api/users/${encodeURIComponent(id)}`, 'PATCH', update, signal)
}

export async function resetUserPassword(
  id: string,
  password: string,
  signal?: AbortSignal,
): Promise<{ revokedSessions: number }> {
  const response = await fetch(`${API_BASE_URL}/api/users/${encodeURIComponent(id)}/password`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': getCsrfToken() },
    body: JSON.stringify({ password }),
    signal,
  })
  await assertResponse(response)
  const payload = await readJson(response)
  if (
    !isRecord(payload) || payload.success !== true ||
    typeof payload.revokedSessions !== 'number' || !Number.isInteger(payload.revokedSessions)
  ) {
    throw new ApiError('La API devolvió una respuesta de restablecimiento inválida.')
  }
  return { revokedSessions: payload.revokedSessions }
}

export async function getUserActivity(id: string, signal?: AbortSignal): Promise<ManagedUserActivity[]> {
  const response = await fetch(`${API_BASE_URL}/api/users/${encodeURIComponent(id)}/activity`, {
    credentials: 'include',
    signal,
  })
  await assertResponse(response)
  const payload = await readJson(response)
  if (!Array.isArray(payload)) throw new ApiError('La API devolvió un historial de usuario inválido.')
  return payload.map(parseActivity)
}
