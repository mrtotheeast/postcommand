// Shared caller verification for edge functions.
//
// Rules for every function that uses this module:
// - Who the caller is comes ONLY from their JWT (auth.getUser). An anon-key token
//   is not a user and is rejected.
// - company_id comes ONLY from the database (auth_company_id rpc, run with the
//   caller's own JWT). Never trust company_id from the request body.
// - Permission checks call has_permission through the caller's JWT, never the
//   service key, so the database decides.

import { createClient, SupabaseClient, User } from 'https://esm.sh/@supabase/supabase-js@2'

export const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

export function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
}

// Use at the top of a handler: `if (req.method === 'OPTIONS') return preflight()`
export function preflight() {
  return new Response('ok', { headers: corsHeaders })
}

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message) }
}

// Turn any thrown error into a JSON response. HttpErrors keep their status and
// message; anything else is a 500 with a generic message (details go to logs).
export function errorResponse(err: unknown) {
  if (err instanceof HttpError) return json({ error: err.message }, err.status)
  console.error('[edge] unhandled error:', (err as Error)?.message ?? err)
  return json({ error: 'Internal error' }, 500)
}

export function adminClient(): SupabaseClient {
  return createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
}

export interface Caller {
  user: User
  email: string | null
  companyId: string | null
  employeeId: string | null
  userClient: SupabaseClient
  admin: SupabaseClient
}

function bearer(req: Request): string | null {
  const h = req.headers.get('authorization') || ''
  const m = /^Bearer\s+(.+)$/i.exec(h.trim())
  return m ? m[1].trim() : null
}

// Verifies the caller is a signed-in user. 401 otherwise.
// companyId / employeeId may be null (e.g. a brand-new sign-up); callers that
// need them should use requireCompany().
export async function requireCaller(req: Request): Promise<Caller> {
  const token = bearer(req)
  if (!token) throw new HttpError(401, 'Unauthorized')
  const userClient = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  // getUser validates the token with the Auth server. The anon key (and the
  // service key) are not user sessions, so they return no user here.
  const { data, error } = await userClient.auth.getUser(token)
  const user = data?.user
  if (error || !user?.id) throw new HttpError(401, 'Unauthorized')

  const [companyRes, employeeRes] = await Promise.all([
    userClient.rpc('auth_company_id'),
    userClient.rpc('auth_employee_id'),
  ])
  return {
    user,
    email: user.email?.toLowerCase() ?? null,
    companyId: (companyRes.data as string | null) ?? null,
    employeeId: (employeeRes.data as string | null) ?? null,
    userClient,
    admin: adminClient(),
  }
}

// 403 unless the caller belongs to a company.
export function requireCompany(caller: Caller): string {
  if (!caller.companyId) throw new HttpError(403, 'Forbidden')
  return caller.companyId
}

export async function hasPermission(caller: Caller, key: string): Promise<boolean> {
  const { data, error } = await caller.userClient.rpc('has_permission', { p_key: key })
  return !error && data === true
}

// 403 unless has_permission(key) is true for the caller.
export async function requirePermission(caller: Caller, key: string): Promise<void> {
  if (!(await hasPermission(caller, key))) throw new HttpError(403, 'Forbidden')
}

// Caller's numeric rank (auth_rank_level). 0 if unknown.
export async function rankLevel(caller: Caller): Promise<number> {
  const { data, error } = await caller.userClient.rpc('auth_rank_level')
  return error || data == null ? 0 : Number(data)
}

// Per-user rate limit backed by function_call_log (service role only).
// 429 when the user already has `max` calls to `fn` in the last `windowSeconds`.
export async function rateLimit(caller: Caller, fn: string, max: number, windowSeconds: number): Promise<void> {
  const since = new Date(Date.now() - windowSeconds * 1000).toISOString()
  const { count, error } = await caller.admin
    .from('function_call_log')
    .select('user_id', { count: 'exact', head: true })
    .eq('user_id', caller.user.id)
    .eq('fn', fn)
    .gte('created_at', since)
  if (error) throw new HttpError(500, 'Rate limit check failed')
  if ((count ?? 0) >= max) throw new HttpError(429, 'Too many requests. Please try again later.')
  const { error: insErr } = await caller.admin
    .from('function_call_log')
    .insert({ user_id: caller.user.id, company_id: caller.companyId, fn })
  if (insErr) throw new HttpError(500, 'Rate limit check failed')
}

// Constant-time string comparison (length is not secret).
export function safeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder()
  const x = enc.encode(a), y = enc.encode(b)
  let diff = x.length ^ y.length
  const n = Math.max(x.length, y.length)
  for (let i = 0; i < n; i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0)
  return diff === 0
}

export function hasCronSecret(req: Request): boolean {
  const secret = Deno.env.get('CRON_SECRET') || ''
  const given = req.headers.get('x-cron-secret') || ''
  return secret.length > 0 && safeEqual(given, secret)
}

// 401 unless the x-cron-secret header matches env CRON_SECRET.
export function requireCronSecret(req: Request): void {
  if (!hasCronSecret(req)) throw new HttpError(401, 'Unauthorized')
}

// True when the request carries the service-role key (function-to-function calls).
export function isServiceCall(req: Request): boolean {
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || ''
  const token = bearer(req) || ''
  return key.length > 0 && safeEqual(token, key)
}

// Platform owner = super_admin whose company is marked is_platform_owner.
export async function isPlatformOwner(caller: Caller): Promise<boolean> {
  const { data } = await caller.userClient
    .from('user_profile')
    .select('role, company:company_id(is_platform_owner)')
    .eq('id', caller.user.id)
    .maybeSingle()
  // deno-lint-ignore no-explicit-any
  const company = (data as any)?.company
  return data?.role === 'super_admin' && company?.is_platform_owner === true
}

// HTML-escape a value for interpolation into email markup.
export function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

const EMAIL_RE = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[^\s@<>()",;:]{2,}$/
export function isEmail(v: unknown): v is string {
  return typeof v === 'string' && v.length <= 254 && EMAIL_RE.test(v.trim())
}

// Redirect URLs passed to Stripe must point back to the app: production, local dev,
// or this project's Vercel preview deployments (https://postcommand-<9-char id>-officer-ready.vercel.app).
// The id is fixed-length so another team whose name ends in "-officer-ready" cannot
// match. No other vercel.app host (including branch aliases) is accepted.
const ALLOWED_ORIGINS = ['https://postcommand.app', 'https://www.postcommand.app', 'http://localhost:5173']
const PREVIEW_HOST = /^postcommand-[a-z0-9]{9}-officer-ready\.vercel\.app$/
export function allowedUrl(value: unknown): string | null {
  if (typeof value !== 'string' || !value) return null
  try {
    const u = new URL(value)
    if (ALLOWED_ORIGINS.includes(u.origin)) return u.toString()
    if (u.protocol === 'https:' && !u.port && !u.username && !u.password && PREVIEW_HOST.test(u.hostname)) return u.toString()
    return null
  } catch { return null }
}
export const APP_ORIGIN = 'https://postcommand.app'
