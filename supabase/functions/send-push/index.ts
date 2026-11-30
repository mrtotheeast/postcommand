// Web push notifications for the caller's own company.
// Request (unchanged): { title, body, url?, type?, target_employee_id? , target_roles? }
// company_id in the body is ignored; the caller's company is used.
//
// - target_employee_id: only that employee's subscriptions; the employee must be in
//   the caller's company. Allowed when the caller IS that employee, or holds the
//   permission for the notice type: shift_published / shift_updated -> schedule.edit,
//   time_off_decision -> leave.approve (any other type: either key).
// - target_roles: subscriptions of employees in the caller's company whose role is
//   listed (filtered in the database query).
// - One of the two is required; company-wide broadcasts are not accepted.
// Signed-in users only; 60 pushes per hour per user.
// Env: VAPID_PRIVATE_KEY, VAPID_PUBLIC_KEY, VAPID_SUBJECT

import webpush from 'npm:web-push@3.6.7'
import { requireCaller, requireCompany, hasPermission, rateLimit, HttpError, json, preflight, errorResponse } from '../_shared/auth.ts'

// Permission needed to push to a single employee, by notice type.
const TARGET_PERMISSION: Record<string, string> = { shift_published: 'schedule.edit', shift_updated: 'schedule.edit', time_off_decision: 'leave.approve' }

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return preflight()
  try {
    const caller = await requireCaller(req)
    const companyId = requireCompany(caller)
    await rateLimit(caller, 'send-push', 60, 3600)

    const input = await req.json().catch(() => ({}))
    const title = String(input?.title ?? '').slice(0, 120)
    const body = String(input?.body ?? '').slice(0, 400)
    const url = typeof input?.url === 'string' && input.url.startsWith('/') && !input.url.startsWith('//') ? input.url : '/'
    const targetEmployeeId: string | null = typeof input?.target_employee_id === 'string' ? input.target_employee_id : null
    const targetRoles: string[] = Array.isArray(input?.target_roles) ? input.target_roles.filter((r: unknown) => typeof r === 'string').slice(0, 50) : []
    if (!title) throw new HttpError(400, 'title required')
    if (!targetEmployeeId && targetRoles.length === 0) throw new HttpError(400, 'target_employee_id or target_roles required')

    let query = caller.admin
      .from('push_subscription')
      .select('subscription_json, employee_id, employee!inner(role, company_id)')
      .eq('company_id', companyId)
      .eq('employee.company_id', companyId)
      .eq('active', true)

    if (targetEmployeeId) {
      const { data: target } = await caller.admin.from('employee').select('id').eq('id', targetEmployeeId).eq('company_id', companyId).maybeSingle()
      if (!target) throw new HttpError(404, 'Employee not found')
      const needed = TARGET_PERMISSION[String(input?.type || '')]
      const allowed = targetEmployeeId === caller.employeeId
        || (needed
          ? await hasPermission(caller, needed)
          : (await hasPermission(caller, 'schedule.edit')) || (await hasPermission(caller, 'leave.approve')))
      if (!allowed) throw new HttpError(403, 'Forbidden')
      query = query.eq('employee_id', targetEmployeeId)
    } else {
      query = query.in('employee.role', targetRoles)
    }

    const { data: subs, error } = await query
    if (error) throw new Error(error.message)
    if (!subs?.length) return json({ sent: 0 })

    webpush.setVapidDetails(
      Deno.env.get('VAPID_SUBJECT') || 'mailto:admin@postcommand.app',
      Deno.env.get('VAPID_PUBLIC_KEY')!,
      Deno.env.get('VAPID_PRIVATE_KEY')!,
    )
    const payload = JSON.stringify({ title, body, url, tag: 'postcommand' })
    let sent = 0, failed = 0

    await Promise.allSettled(
      // deno-lint-ignore no-explicit-any
      subs.map(async ({ subscription_json, employee_id }: any) => {
        try {
          await webpush.sendNotification(subscription_json, payload)
          sent++
        } catch (e) {
          failed++
          // Expired or invalid: deactivate only this subscription (matched by endpoint).
          const status = (e as { statusCode?: number })?.statusCode
          const endpoint = subscription_json?.endpoint
          if ((status === 410 || status === 404) && endpoint) {
            await caller.admin.from('push_subscription').update({ active: false })
              .eq('employee_id', employee_id)
              .eq('subscription_json->>endpoint', endpoint)
          }
        }
      }),
    )
    return json({ sent, failed })
  } catch (err) {
    return errorResponse(err)
  }
})
