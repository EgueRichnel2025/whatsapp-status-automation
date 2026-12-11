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

export type ContentStatus = 'draft' | 'active' | 'archived'

export interface ContentItem {
  content_id: string
  title: string
  text_body: string
  status: ContentStatus
  created_at: string
  updated_at: string
  media_asset_id: string | null
  media_mime_type: string | null
  media_filename: string | null
}

export interface ContentList {
  items: ContentItem[]
  total: number
  limit: number
  offset: number
}

export interface ContentCreatePayload {
  title: string
  text_body: string
}

export type ContentUpdatePayload = Partial<ContentCreatePayload> & {
  status?: ContentStatus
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

  if (init.body && !(init.body instanceof FormData)) {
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

export function listTenantContents(
  session: Session,
  tenantId: string,
  options: { status?: ContentStatus; q?: string; limit?: number; offset?: number } = {},
): Promise<ContentList> {
  const params = new URLSearchParams()
  if (options.status) params.set('status', options.status)
  if (options.q?.trim()) params.set('q', options.q.trim())
  params.set('limit', String(options.limit ?? 60))
  params.set('offset', String(options.offset ?? 0))
  return request<ContentList>(
    `/v1/tenants/${encodeURIComponent(tenantId)}/contents?${params.toString()}`,
    session,
  )
}

export function createTenantContent(
  session: Session,
  tenantId: string,
  payload: ContentCreatePayload,
): Promise<ContentItem> {
  return request<ContentItem>(
    `/v1/tenants/${encodeURIComponent(tenantId)}/contents`,
    session,
    { method: 'POST', body: JSON.stringify(payload) },
  )
}

export function createTenantContentWithMedia(
  session: Session,
  tenantId: string,
  payload: { title: string; text_body: string; file: File },
): Promise<ContentItem> {
  const form = new FormData()
  form.set('title', payload.title)
  form.set('text_body', payload.text_body)
  form.set('file', payload.file)
  return request<ContentItem>(
    '/v1/tenants/' + encodeURIComponent(tenantId) + '/contents/with-media',
    session,
    { method: 'POST', body: form },
  )
}

export async function downloadTenantMedia(
  session: Session,
  tenantId: string,
  mediaAssetId: string,
): Promise<Blob> {
  const path = '/v1/tenants/' + encodeURIComponent(tenantId)
    + '/media/' + encodeURIComponent(mediaAssetId) + '/file'
  const headers = new Headers({
    Authorization: 'Bearer ' + session.access_token,
    Accept: '*/*',
  })
  let response: Response
  try {
    response = await fetch(apiBaseUrl + path, { headers })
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
    throw new ProductAPIError(
      body.error?.message || 'Le chargement du média a échoué (HTTP ' + response.status + ').',
      response.status,
      body.error?.code,
      body.error?.retryable,
    )
  }
  return response.blob()
}

export function updateTenantContent(
  session: Session,
  tenantId: string,
  contentId: string,
  payload: ContentUpdatePayload,
): Promise<ContentItem> {
  return request<ContentItem>(
    `/v1/tenants/${encodeURIComponent(tenantId)}/contents/${encodeURIComponent(contentId)}`,
    session,
    { method: 'PATCH', body: JSON.stringify(payload) },
  )
}
