import type { Session } from '@supabase/supabase-js'

const apiBaseUrl = (import.meta.env.VITE_PRODUCT_API_URL || '/api').replace(/\/$/, '')

export interface CurrentUser {
  user_id: string
  email: string
  display_name: string | null
  status: string
}

export interface Tenant {
  tenant_id: string
  slug: string
  name: string
  timezone: string
  role: string
  status: string
}

interface APIErrorBody {
  error?: {
    code?: string
    message?: string
    retryable?: boolean
    correlation_id?: string
  }
}

export class ProductAPIError extends Error {
  code: string
  status: number
  retryable: boolean

  constructor(message: string, status: number, code = 'API_ERROR', retryable = false) {
    super(message)
    this.name = 'ProductAPIError'
    this.status = status
    this.code = code
    this.retryable = retryable
  }
}

async function request<T>(
  path: string,
  session: Session,
  init: RequestInit = {},
): Promise<T> {
  const headers = new Headers(init.headers)
  headers.set('Authorization', 'Bearer ' + session.access_token)
  headers.set('Accept', 'application/json')

  if (init.body) {
    headers.set('Content-Type', 'application/json')
  }

  let response: Response
  try {
    response = await fetch(apiBaseUrl + path, { ...init, headers })
  } catch {
    throw new ProductAPIError(
      'Le serveur API ne répond pas. Vérifie que FastAPI est démarré.',
      0,
      'API_UNREACHABLE',
      true,
    )
  }

  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as APIErrorBody
    const fallbackMessage = response.status === 502 || response.status === 503 || response.status === 504
      ? `Le serveur API est indisponible (HTTP ${response.status}). Vérifie que FastAPI fonctionne sur le port 8000.`
      : `La requête a échoué côté serveur (HTTP ${response.status}).`
    throw new ProductAPIError(
      body.error?.message || fallbackMessage,
      response.status,
      body.error?.code,
      body.error?.retryable,
    )
  }

  if (response.status === 204) {
    return undefined as T
  }

  return (await response.json()) as T
}

export function getCurrentUser(session: Session): Promise<CurrentUser> {
  return request<CurrentUser>('/v1/me', session)
}

export function listTenants(session: Session): Promise<Tenant[]> {
  return request<Tenant[]>('/v1/tenants', session)
}

export function createTenant(
  session: Session,
  payload: { name: string; slug: string; timezone: string },
): Promise<Tenant> {
  return request<Tenant>('/v1/tenants', session, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}
