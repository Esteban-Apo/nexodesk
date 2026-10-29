import { ApiError, API_BASE_URL, isRecord, readApiError } from './api'
import type { AuthUser, UserRole } from '../types/auth'

let csrfToken: string | null = null

function isUserRole(value: unknown): value is UserRole {
  return value === 'ADMIN' || value === 'REQUESTER' || value === 'TECHNICIAN'
}

function parseAuthResponse(value: unknown): { user: AuthUser; csrfToken: string } {
  if (
    !isRecord(value) ||
    !isRecord(value.user) ||
    typeof value.user.id !== 'string' ||
    typeof value.user.name !== 'string' ||
    typeof value.user.email !== 'string' ||
    !isUserRole(value.user.role) ||
    typeof value.csrfToken !== 'string' ||
    !/^[A-Za-z0-9_-]{43}$/.test(value.csrfToken)
  ) {
    throw new ApiError('La API devolvió una sesión con un formato inesperado.')
  }

  return {
    user: {
      id: value.user.id,
      name: value.user.name,
      email: value.user.email,
      role: value.user.role,
    },
    csrfToken: value.csrfToken,
  }
}

async function readResponse(response: Response): Promise<unknown> {
  try {
    return await response.json()
  } catch {
    throw new ApiError('La API devolvió una respuesta JSON inválida.')
  }
}

export async function getCurrentUser(signal?: AbortSignal): Promise<AuthUser | null> {
  const response = await fetch(`${API_BASE_URL}/api/auth/me`, {
    credentials: 'include',
    signal,
  })
  if (response.status === 401) {
    csrfToken = null
    return null
  }
  if (!response.ok) throw await readApiError(response)

  const payload = parseAuthResponse(await readResponse(response))
  csrfToken = payload.csrfToken
  return payload.user
}

export async function login(email: string, password: string): Promise<AuthUser> {
  const response = await fetch(`${API_BASE_URL}/api/auth/login`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  })
  if (!response.ok) throw await readApiError(response)

  const payload = parseAuthResponse(await readResponse(response))
  csrfToken = payload.csrfToken
  return payload.user
}

export async function logout(): Promise<void> {
  const response = await fetch(`${API_BASE_URL}/api/auth/logout`, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'X-CSRF-Token': csrfToken ?? '',
    },
  })
  csrfToken = null
  if (!response.ok && response.status !== 401) throw await readApiError(response)
}

export function getCsrfToken(): string {
  return csrfToken ?? ''
}
