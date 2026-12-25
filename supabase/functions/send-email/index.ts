// Branded transactional email via Resend.
//
// Request (unchanged): { type, to, data }. Response: { ok: true, id } or { error }.
//
// Who may send what:
// - Every call needs a signed-in user (300 emails per hour per user), except one
//   internal path: process-scheduled-invoices calls with the service-role key and
//   may only send type 'invoice'.
// - Branding always comes from the caller's company (body company_id is ignored).
// - Recipients by type:
//     invoice, invoice_reminder   invoices.edit; `to` must be the invoice's
//                                 client_email or a contact of the invoice's client
//                                 (invoice looked up by data.invoice_id in the
//                                 caller's company). Invoice number, amount, due
//                                 date and PDF come from the invoice row.
//     timesheet_approved/rejected, pto_approved/denied, schedule_published,
//     schedule_updated, training_assigned
//                                 `to` must be an employee of the caller's company;
//                                 pto_* also need leave.approve, schedule_* need schedule.edit
//     welcome                     the caller's own email, an employee of the
//                                 company, or (with clients.edit) a client contact
//                                 of the company
//     enterprise_welcome          `to` must equal the caller's own email
//     enterprise_signup_alert     always sent to env PLATFORM_ALERT_EMAIL; `to` is ignored
// - invoice and invoice_reminder are refused (422) when the invoice has no line
//   items or its total is $0.00.
// - Every interpolated value is HTML-escaped. No em dashes or emoji in the text.

import { requireCaller, hasPermission, rateLimit, isServiceCall, adminClient, esc, isEmail, HttpError, json, preflight, errorResponse, APP_ORIGIN, type Caller } from '../_shared/auth.ts'
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { invoiceSendRefusal } from '../_shared/invoiceRules.ts'

const INVOICE_PDF_SECONDS = 7 * 24 * 60 * 60

const EMPLOYEE_TYPES = new Set(['timesheet_approved', 'timesheet_rejected', 'pto_approved', 'pto_denied', 'schedule_published', 'schedule_updated', 'training_assigned'])
// Extra permission for some employee notices.
const TYPE_PERMISSION: Record<string, string> = { pto_approved: 'leave.approve', pto_denied: 'leave.approve', schedule_published: 'schedule.edit', schedule_updated: 'schedule.edit' }

// ── helpers ───────────────────────────────────────────────────────────────────

// Case-insensitive exact match for ilike (escape its wildcards).
function likeExact(email: string) {
  return email.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_')
}

async function employeeInCompany(admin: SupabaseClient, companyId: string, email: string) {
  const { data } = await admin.from('employee').select('id').eq('company_id', companyId).ilike('email', likeExact(email)).limit(1)
  return (data?.length ?? 0) > 0
}

// A client contact (client_contact.email) in the company. The app's client.contact_email
// is the main contact's email from client_contact, so this covers it.
async function clientContactInCompany(admin: SupabaseClient, companyId: string, email: string, clientId?: string | null) {
  let q = admin.from('client_contact').select('id, client:client_id!inner(company_id)').eq('client.company_id', companyId).ilike('email', likeExact(email)).limit(1)
  if (clientId) q = q.eq('client_id', clientId)
  const { data } = await q
  return (data?.length ?? 0) > 0
}

const plain = (v: unknown) => String(v ?? '').replace(/[\r\n]+/g, ' ').trim()
const money = (n: unknown) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(Number(n) || 0)
function dateText(v: unknown): string {
  if (!v) return 'Not set'
  const s = String(v)
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s}T12:00:00Z` : s)
  return isNaN(d.getTime()) ? s : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
}
// A stored invoice PDF value is a storage path; legacy rows may hold a public URL.
function invoicePdfPath(value: unknown): string | null {
  if (typeof value !== 'string' || !value) return null
  if (!/^https?:\/\//i.test(value)) return value.replace(/^\/+/, '')
  const marker = '/object/public/invoices/'
  const i = value.indexOf(marker)
  return i === -1 ? null : decodeURIComponent(value.slice(i + marker.length).split(/[?#]/)[0])
}

function button(href: string, label: string, color: string, textColor = '#ffffff') {
  return `
        <div style="text-align:center;margin:28px 0;">
          <a href="${esc(href)}" style="display:inline-block;background:${color};color:${textColor};font-weight:700;font-size:14px;letter-spacing:1px;text-transform:uppercase;text-decoration:none;padding:16px 40px;border-radius:8px;">${esc(label)}</a>
        </div>`
}
function detailTable(rows: Array<[string, unknown]>) {
  const body = rows
    .filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== '')
    .map(([k, v]) => `<tr><td style="padding:12px 16px;font-size:12px;font-weight:700;color:#64748b;letter-spacing:1px;text-transform:uppercase;border-bottom:1px solid #e2e8f0;width:40%;">${esc(k)}</td><td style="padding:12px 16px;font-size:15px;color:#0f172a;border-bottom:1px solid #e2e8f0;">${esc(v)}</td></tr>`)
    .join('')
  return body ? `<table style="width:100%;background:#f8fafc;border-radius:8px;border:1px solid #e2e8f0;border-collapse:collapse;margin:0 0 24px;">${body}</table>` : ''
}
const h2 = (t: string) => `<h2 style="margin:0 0 8px;font-size:22px;color:#0f172a;">${esc(t)}</h2>`
const para = (html: string) => `<p style="margin:0 0 16px;font-size:15px;color:#475569;line-height:1.6;">${html}</p>`

// ── handler ───────────────────────────────────────────────────────────────────

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return preflight()
  try {
    const input = await req.json().catch(() => null)
    const type = typeof input?.type === 'string' ? input.type : ''
    // deno-lint-ignore no-explicit-any
    const data: Record<string, any> = input?.data && typeof input.data === 'object' ? input.data : {}
    let to = typeof input?.to === 'string' ? input.to.trim() : ''

    const admin = adminClient()
    let caller: Caller | null = null
    let companyId: string | null = null
    // deno-lint-ignore no-explicit-any
    let invoice: any = null

    if (isServiceCall(req)) {
      // Internal: process-scheduled-invoices. Company comes from the invoice row.
      if (type !== 'invoice') throw new HttpError(403, 'Forbidden')
      const { data: inv } = await admin.from('invoice').select('*').eq('id', String(data.invoice_id || '')).maybeSingle()
      if (!inv || !inv.client_email || inv.client_email.toLowerCase() !== to.toLowerCase()) throw new HttpError(403, 'Recipient not allowed')
      const refusal = await invoiceSendRefusal(admin, inv)
      if (refusal) throw new HttpError(422, refusal)
      invoice = inv
      companyId = inv.company_id
    } else {
      caller = await requireCaller(req)
      companyId = caller.companyId
      await rateLimit(caller, 'send-email', 300, 3600)   // schedule publishing sends one per employee

      if (type === 'enterprise_signup_alert') {
        const alertTo = Deno.env.get('PLATFORM_ALERT_EMAIL') || ''
        if (!isEmail(alertTo)) throw new HttpError(500, 'PLATFORM_ALERT_EMAIL not configured')
        to = alertTo
      } else {
        if (!isEmail(to)) throw new HttpError(400, 'Invalid recipient')
        const email = to.toLowerCase()
        if (type === 'enterprise_welcome') {
          if (email !== caller.email) throw new HttpError(403, 'Recipient not allowed')
        } else {
          if (!companyId) throw new HttpError(403, 'Forbidden')
          if (type === 'invoice' || type === 'invoice_reminder') {
            if (!(await hasPermission(caller, 'invoices.edit'))) throw new HttpError(403, 'Forbidden')
            const { data: inv } = await admin.from('invoice').select('*').eq('id', String(data.invoice_id || '')).eq('company_id', companyId).maybeSingle()
            if (!inv) throw new HttpError(404, 'Invoice not found')
            const ok = (inv.client_email && inv.client_email.toLowerCase() === email)
              || (inv.client_id && await clientContactInCompany(admin, companyId, email, inv.client_id))
            if (!ok) throw new HttpError(403, 'Recipient not allowed')
            const refusal = await invoiceSendRefusal(admin, inv)
            if (refusal) throw new HttpError(422, refusal)
            invoice = inv
          } else if (EMPLOYEE_TYPES.has(type)) {
            const needed = TYPE_PERMISSION[type]
            if (needed && !(await hasPermission(caller, needed))) throw new HttpError(403, 'Forbidden')
            if (!(await employeeInCompany(admin, companyId, email))) throw new HttpError(403, 'Recipient not allowed')
          } else if (type === 'welcome') {
            const ok = email === caller.email
              || await employeeInCompany(admin, companyId, email)
              || (await hasPermission(caller, 'clients.edit') && await clientContactInCompany(admin, companyId, email))
            if (!ok) throw new HttpError(403, 'Recipient not allowed')
          } else {
            throw new HttpError(400, `Unknown email type: ${type}`)
          }
        }
      }
    }

    // ── Branding (caller's company) ────────────────────────────────────────────
    const { data: company } = companyId
      ? await admin.from('company').select('name, logo_url, email, phone, primary_color').eq('id', companyId).maybeSingle()
      : { data: null }
    const rawCompanyName = plain(company?.name) || 'PostCommand'
    const companyName  = esc(rawCompanyName)
    const companyLogo  = typeof company?.logo_url === 'string' && /^https:\/\//.test(company.logo_url) ? company.logo_url : null
    const companyEmail = isEmail(company?.email) ? company.email : 'noreply@postcommand.app'
    const companyPhone = plain(company?.phone) || null
    const primaryColor = typeof company?.primary_color === 'string' && /^#[0-9a-f]{3,8}$/i.test(company.primary_color) ? company.primary_color : '#1a2e4a'

    function branded(subject: string, body: string) {
      return {
        subject,
        html: `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"/><meta name="viewport" content="width=device-width, initial-scale=1.0"/><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#f0f4f8;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f0f4f8;padding:40px 20px;">
    <tr><td align="center">
      <table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;">
        <tr><td style="background:${primaryColor};border-radius:12px 12px 0 0;padding:32px 40px;text-align:center;">
          ${companyLogo
            ? `<img src="${esc(companyLogo)}" alt="${companyName}" style="max-height:60px;max-width:200px;object-fit:contain;margin-bottom:8px;"/>`
            : `<div style="font-size:24px;font-weight:800;color:#ffffff;letter-spacing:2px;text-transform:uppercase;">${companyName}</div>`}
          <div style="font-size:11px;color:rgba(255,255,255,0.6);letter-spacing:2px;text-transform:uppercase;margin-top:4px;">Powered by PostCommand</div>
        </td></tr>
        <tr><td style="background:#ffffff;padding:40px;">${body}</td></tr>
        <tr><td style="background:#f8fafc;border-radius:0 0 12px 12px;padding:24px 40px;text-align:center;border-top:1px solid #e2e8f0;">
          <div style="font-size:12px;color:#94a3b8;line-height:1.6;">
            ${companyName}${companyPhone ? ` &middot; ${esc(companyPhone)}` : ''}${companyEmail !== 'noreply@postcommand.app' ? ` &middot; <a href="mailto:${esc(companyEmail)}" style="color:#94a3b8;">${esc(companyEmail)}</a>` : ''}
          </div>
          <div style="font-size:11px;color:#cbd5e1;margin-top:8px;">This email was sent via PostCommand Workforce Management</div>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`,
      }
    }

    const firstName = esc(plain(data.firstName) || 'there')
    let emailPayload: { subject: string; html: string }

    switch (type) {
      case 'welcome': {
        emailPayload = branded(`Welcome to ${rawCompanyName}`, `
          ${h2(`You're all set, ${plain(data.firstName) || 'there'}.`)}
          ${para(`Your ${companyName} account is ready. Sign in to view your schedule, documents and messages.`)}
          ${button(`${APP_ORIGIN}/login`, 'Sign In', primaryColor)}`)
        break
      }

      case 'timesheet_approved': {
        emailPayload = branded('Your timesheet was approved', `
          ${h2('Timesheet approved')}
          ${para(`Hi ${firstName}, your timesheet has been approved.`)}
          ${detailTable([['Date', dateText(data.date)], ['Hours', plain(data.hours)], ['Site', plain(data.siteName)]])}
          ${button(`${APP_ORIGIN}/timesheets`, 'View Timesheets', primaryColor)}`)
        break
      }

      case 'timesheet_rejected': {
        emailPayload = branded('Your timesheet needs attention', `
          ${h2('Timesheet returned')}
          ${para(`Hi ${firstName}, your timesheet was not approved. Please review the reason below and contact your supervisor if you have questions.`)}
          ${detailTable([['Date', dateText(data.date)], ['Reason', plain(data.reason) || 'No reason given']])}
          ${button(`${APP_ORIGIN}/timesheets`, 'View Timesheets', primaryColor)}`)
        break
      }

      case 'pto_approved': {
        emailPayload = branded('Your time off request was approved', `
          ${h2('Time off approved')}
          ${para(`Hi ${firstName}, your time off request has been approved.`)}
          ${detailTable([['Type', plain(data.ptoType)], ['Start', dateText(data.startDate)], ['End', dateText(data.endDate)], ['Days', plain(data.days)]])}
          ${button(`${APP_ORIGIN}/time-off`, 'View Time Off', primaryColor)}`)
        break
      }

      case 'pto_denied': {
        emailPayload = branded('Your time off request was not approved', `
          ${h2('Time off not approved')}
          ${para(`Hi ${firstName}, your time off request was not approved. Please contact your supervisor if you have questions.`)}
          ${detailTable([['Type', plain(data.ptoType)], ['Start', dateText(data.startDate)], ['End', dateText(data.endDate)]])}
          ${button(`${APP_ORIGIN}/time-off`, 'View Time Off', primaryColor)}`)
        break
      }

      case 'schedule_published': {
        const count = Number(data.shiftCount) || 0
        const period = plain(data.period || data.weekOf)
        emailPayload = branded(period ? `Your schedule is ready: ${period}` : 'Your schedule is ready', `
          ${h2('Schedule published')}
          ${para(`Hi ${firstName}, your schedule${period ? ` for <strong>${esc(period)}</strong>` : ''} has been published. You have <strong>${count} shift${count === 1 ? '' : 's'}</strong> assigned.`)}
          ${button(`${APP_ORIGIN}/scheduling`, 'View My Schedule', primaryColor)}`)
        break
      }

      case 'schedule_updated': {
        const period = plain(data.period || data.weekOf)
        emailPayload = branded(period ? `Your shift was updated: ${period}` : 'Your shift was updated', `
          ${h2('Shift updated')}
          ${para(`Hi ${firstName}, a published shift${period ? ` on <strong>${esc(period)}</strong>` : ''} was updated. Please check your schedule for the new details.`)}
          ${button(`${APP_ORIGIN}/scheduling`, 'View My Schedule', primaryColor)}`)
        break
      }

      case 'training_assigned': {
        emailPayload = branded(`New training assigned: ${plain(data.courseTitle) || 'Course'}`, `
          ${h2('New training assigned')}
          ${para(`Hi ${firstName}, a training course has been assigned to you.`)}
          ${detailTable([['Course', plain(data.courseTitle)], ['Due', data.dueDate ? plain(data.dueDate) : null], ['Duration', plain(data.duration)]])}
          ${button(`${APP_ORIGIN}/training`, 'Start Training', primaryColor)}`)
        break
      }

      case 'enterprise_signup_alert': {
        emailPayload = branded(`New enterprise signup: ${plain(data.signupCompany) || 'Unknown company'}`, `
          ${h2('New enterprise account created')}
          ${para('Review and onboard this account.')}
          ${detailTable([
            ['Company', plain(data.signupCompany)],
            ['Admin name', plain(data.adminName)],
            ['Admin email', plain(data.adminEmail)],
            ['Phone', plain(data.phone)],
            ['State', plain(data.state)],
            ['Officer count', plain(data.officerCount)],
            ['Payroll add-on', plain(data.wantsPayroll)],
            ['Signed in as', caller?.email || ''],
          ])}`)
        break
      }

      case 'enterprise_welcome': {
        emailPayload = branded('Welcome to PostCommand Enterprise', `
          ${h2(`Welcome, ${plain(data.firstName) || 'there'}.`)}
          ${para('Your <strong>PostCommand Enterprise</strong> account has been created and your 14-day free trial has started.')}
          ${para('Our team will reach out within one business day to schedule your onboarding call and help you configure your account, including integrations, data migration and team setup.')}
          ${button(`${APP_ORIGIN}/login`, 'Sign In to PostCommand', '#c8a84b', '#0d0f14')}
          <p style="margin:24px 0 0;font-size:13px;color:#94a3b8;text-align:center;">Questions? Reply to this email or contact <a href="mailto:support@postcommand.app" style="color:#94a3b8;">support@postcommand.app</a></p>`)
        break
      }

      case 'invoice': {
        const invoiceNumber = plain(invoice.invoice_number) || 'Invoice'
        const totalCents = Math.round((Number(invoice.total) || 0) * 100)

        // View link: short-lived signed URL for the private PDF, if one has been generated.
        let pdfLink: string | null = null
        const pdfPath = invoicePdfPath(invoice.pdf_url)
        if (pdfPath) {
          const { data: signed } = await admin.storage.from('invoices').createSignedUrl(pdfPath, INVOICE_PDF_SECONDS)
          pdfLink = signed?.signedUrl || null
        }

        // Pay Now: one-time Stripe Checkout on the company's connected account.
        let payNowUrl: string | null = null
        const stripeKey = Deno.env.get('STRIPE_SECRET_KEY')
        const { data: payAccount } = await admin.from('company_payment_account').select('stripe_account_id, charges_enabled').eq('company_id', companyId).maybeSingle()
        if (stripeKey && payAccount?.charges_enabled && totalCents > 0) {
          try {
            const params = new URLSearchParams()
            params.append('mode', 'payment')
            params.append('line_items[0][price_data][currency]', 'usd')
            params.append('line_items[0][price_data][unit_amount]', String(totalCents))
            params.append('line_items[0][price_data][product_data][name]', `Invoice ${invoiceNumber}`)
            params.append('line_items[0][quantity]', '1')
            params.append('success_url', `${APP_ORIGIN}/portal?payment=success`)
            params.append('cancel_url', `${APP_ORIGIN}/portal`)
            params.append('metadata[invoice_id]', invoice.id)
            params.append('metadata[company_id]', companyId || '')
            const stripeRes = await fetch('https://api.stripe.com/v1/checkout/sessions', {
              method: 'POST',
              headers: { 'Authorization': `Bearer ${stripeKey}`, 'Content-Type': 'application/x-www-form-urlencoded', 'Stripe-Account': payAccount.stripe_account_id },
              body: params,
            })
            const stripeData = await stripeRes.json()
            if (stripeRes.ok && stripeData.url) payNowUrl = stripeData.url
          } catch { /* no Pay Now button; the email still sends */ }
        }

        emailPayload = branded(`Invoice ${invoiceNumber} from ${rawCompanyName}`, `
          ${h2(`Invoice ${invoiceNumber}`)}
          ${para(`Here is your invoice from <strong>${companyName}</strong>.`)}
          ${detailTable([['Amount due', money(invoice.total)], ['Due date', dateText(invoice.due_date)]])}
          ${payNowUrl ? button(payNowUrl, 'Pay Now', '#0f172a') : ''}
          ${pdfLink ? button(pdfLink, 'View Invoice', '#c8a84b', '#0d0f14') : ''}
          <p style="margin:24px 0 0;font-size:13px;color:#94a3b8;text-align:center;line-height:1.6;">Questions about this invoice? Reply to this email or contact <a href="mailto:${esc(companyEmail)}" style="color:#94a3b8;">${esc(companyEmail)}</a></p>`)
        break
      }

      case 'invoice_reminder': {
        const invoiceNumber = plain(invoice.invoice_number) || 'Invoice'
        emailPayload = branded(`Payment reminder: invoice ${invoiceNumber}`, `
          ${h2('Payment reminder')}
          ${para(`This is a reminder that invoice <strong>${esc(invoiceNumber)}</strong> from <strong>${companyName}</strong> is outstanding.`)}
          ${detailTable([['Amount due', money(invoice.total)], ['Due date', dateText(invoice.due_date)]])}
          <p style="margin:24px 0 0;font-size:13px;color:#94a3b8;text-align:center;">If you have already paid, please disregard this notice. Questions? Contact <a href="mailto:${esc(companyEmail)}" style="color:#94a3b8;">${esc(companyEmail)}</a></p>`)
        break
      }

      default:
        throw new HttpError(400, `Unknown email type: ${type}`)
    }

    // ── Send via Resend ────────────────────────────────────────────────────────
    const resendKey = Deno.env.get('RESEND_API_KEY')
    if (!resendKey) throw new HttpError(500, 'RESEND_API_KEY not set')
    const fromName = rawCompanyName.replace(/[<>"]/g, '')

    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${resendKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: `${fromName} <noreply@postcommand.app>`,
        to: [to],
        subject: plain(emailPayload.subject),
        html: emailPayload.html,
      }),
    })
    const result = await res.json().catch(() => ({}))
    if (!res.ok) {
      console.error('[send-email] Resend error:', res.status, JSON.stringify(result))
      return json({ error: 'Email could not be sent' }, 502)
    }
    return json({ ok: true, id: result.id })
  } catch (err) {
    return errorResponse(err)
  }
})
