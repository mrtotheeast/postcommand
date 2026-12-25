// NPS Hub -> PostCommand one-way sync.
// Auth: shared secret in header x-hub-secret (env NPS_HUB_SYNC_SECRET). No JWT, so verify_jwt is off.
// Scope: hard-coded to the NPS company. company_id is never read from the request.
// Actions: ping, client_upsert, credential_upsert, credential_revoke. All writes are idempotent by (company, source, external_id).
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const NPS_COMPANY_ID = '9af02c98-04f3-4dbd-9f7e-07e7f9bbdc6c'
const SOURCE = 'nps_hub'
const H = { 'Content-Type': 'application/json' }

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: H })
}
function safeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder()
  const x = enc.encode(a), y = enc.encode(b)
  let diff = x.length ^ y.length
  const n = Math.max(x.length, y.length)
  for (let i = 0; i < n; i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0)
  return diff === 0
}
const str = (v: unknown, max: number): string | null => {
  if (typeof v !== 'string') return null
  const t = v.trim()
  return t.length > 0 && t.length <= max ? t : null
}
const isEmail = (v: unknown): v is string => typeof v === 'string' && v.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)
const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(Date.parse(v))
const isHttps = (v: unknown): v is string => typeof v === 'string' && v.length <= 500 && /^https:\/\//.test(v)

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405)

  const secret = Deno.env.get('NPS_HUB_SYNC_SECRET') || ''
  if (secret.length < 24) return json({ error: 'not_configured' }, 503)
  if (!safeEqual(req.headers.get('x-hub-secret') || '', secret)) return json({ error: 'unauthorized' }, 401)

  let body: Record<string, unknown>
  try { body = await req.json() } catch { return json({ error: 'bad_json' }, 400) }

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  try {
    switch (body.action) {
      case 'ping':
        return json({ ok: true, service: 'nps-hub-sync' })

      case 'client_upsert': {
        const ref = str(body.lead_ref, 64)
        const name = str(body.name, 160)
        const c = (body.contact ?? {}) as Record<string, unknown>
        const contactName = str(c.full_name, 160)
        if (!ref || !name || !contactName || !isEmail(c.email)) return json({ error: 'invalid_input' }, 400)

        const { data: existing, error: e1 } = await db.from('client').select('id')
          .eq('company_id', NPS_COMPANY_ID).eq('source', SOURCE).eq('external_id', ref).maybeSingle()
        if (e1) throw e1
        // PostCommand owns the client after creation: never overwrite.
        if (existing) return json({ ok: true, created: false, client_id: existing.id })

        const { data: cl, error: e2 } = await db.from('client').insert({
          company_id: NPS_COMPANY_ID, name, legal_name: str(body.legal_name, 160),
          service_type: str(body.service_type, 80), notes: str(body.notes, 2000),
          contract_start_date: isDate(body.contract_start_date) ? body.contract_start_date : null,
          contract_end_date: isDate(body.contract_end_date) ? body.contract_end_date : null,
          status: 'active', system_access: false, source: SOURCE, external_id: ref,
        }).select('id').single()
        if (e2) throw e2

        const { error: e3 } = await db.from('client_contact').insert({
          client_id: cl.id, company_id: NPS_COMPANY_ID, full_name: contactName,
          email: (c.email as string).toLowerCase(), phone: str(c.phone, 40), title: str(c.title, 120),
          is_main_contact: true, invite_status: 'pending', source: SOURCE, external_id: ref,
        })
        if (e3) {
          await db.from('client').delete().eq('id', cl.id) // no orphan client without a contact
          throw e3
        }
        return json({ ok: true, created: true, client_id: cl.id })
      }

      case 'credential_upsert': {
        const rid = str(body.record_id, 64)
        const course = str(body.course_name, 200)
        if (!rid || !course || !isEmail(body.student_email) || !isDate(body.training_date)) return json({ error: 'invalid_input' }, 400)
        if (body.expiration_date != null && !isDate(body.expiration_date)) return json({ error: 'invalid_input' }, 400)
        if (body.result !== 'pass' && body.result !== 'completed') return json({ ok: true, skipped: 'result_not_passing' })

        const email = (body.student_email as string).toLowerCase()
        const { data: emps, error: e1 } = await db.from('employee').select('id').eq('company_id', NPS_COMPANY_ID).ilike('email', email)
        if (e1) throw e1
        if (!emps || emps.length !== 1) return json({ ok: true, skipped: emps && emps.length > 1 ? 'ambiguous_employee' : 'no_matching_employee' })

        const expiry = (body.expiration_date as string | null) ?? null
        const row = {
          company_id: NPS_COMPANY_ID, employee_id: emps[0].id, credential_type: 'training_certificate',
          credential_name: course, credential_number: str(body.certificate_id, 80),
          issuing_authority: 'Nationwide Police Services, LLC', issue_date: body.training_date as string,
          expiry_date: expiry, status: expiry && expiry < new Date().toISOString().slice(0, 10) ? 'expired' : 'active',
          verification_url: isHttps(body.verification_url) ? body.verification_url : null,
          source: SOURCE, external_id: rid,
        }
        const { data: ex, error: e2 } = await db.from('credential').select('id')
          .eq('company_id', NPS_COMPANY_ID).eq('source', SOURCE).eq('external_id', rid).maybeSingle()
        if (e2) throw e2
        if (ex) {
          const { error } = await db.from('credential').update(row).eq('id', ex.id)
          if (error) throw error
          return json({ ok: true, created: false, credential_id: ex.id })
        }
        const { data: ins, error: e3 } = await db.from('credential').insert(row).select('id').single()
        if (e3) throw e3
        return json({ ok: true, created: true, credential_id: ins.id })
      }

      case 'credential_revoke': {
        // Used when a record is changed to a non-passing result. Never deletes: the row is kept for the retention period.
        const rid = str(body.record_id, 64)
        if (!rid) return json({ error: 'invalid_input' }, 400)
        const { data: ex, error: e1 } = await db.from('credential').select('id, status')
          .eq('company_id', NPS_COMPANY_ID).eq('source', SOURCE).eq('external_id', rid).maybeSingle()
        if (e1) throw e1
        if (!ex) return json({ ok: true, skipped: 'no_matching_credential' })
        if (ex.status === 'revoked') return json({ ok: true, created: false, credential_id: ex.id, already: true })
        const { error } = await db.from('credential').update({ status: 'revoked' }).eq('id', ex.id)
        if (error) throw error
        return json({ ok: true, credential_id: ex.id, revoked: true })
      }

      default:
        return json({ error: 'unknown_action' }, 400)
    }
  } catch (err) {
    console.error('nps-hub-sync error', (err as Error)?.message ?? err)
    return json({ error: 'server_error' }, 500)
  }
})
