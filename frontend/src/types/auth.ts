export type UserRole = 'ADMIN' | 'REQUESTER' | 'TECHNICIAN'

export type AuthUser = {
  id: string
  name: string
  email: string
  role: UserRole
}
