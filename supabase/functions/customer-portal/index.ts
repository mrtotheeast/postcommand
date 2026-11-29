// Stripe Customer Portal session for the caller's own company subscription.
// Caller must be signed in and a super_admin (same gate as Billing.jsx; no
// billing permission key exists yet). company_id in the body is ignored.
import Stripe from 'npm:stripe@14.21.0'
import { requireCaller, requireCompany, HttpError, json, preflight, errorResponse, allowedUrl, APP_ORIGIN } from '../_shared/auth.ts'

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return preflight()
  try {
    const caller = await requireCaller(req)
    const companyId = requireCompany(caller)
    const { data: me } = await caller.userClient.from('user_profile').select('role').eq('id', caller.user.id).maybeSingle()
    if (me?.role !== 'super_admin') throw new HttpError(403, 'Forbidden')

    const body = await req.json().catch(() => ({}))
    const returnUrl = allowedUrl(body?.return_url) || `${APP_ORIGIN}/billing`

    const { data } = await caller.admin.from('company_subscription').select('stripe_customer_id').eq('company_id', companyId).maybeSingle()
    if (!data?.stripe_customer_id) throw new HttpError(404, 'No Stripe customer found')

    const stripe = new Stripe(Deno.env.get('STRIPE_SECRET_KEY')!, { apiVersion: '2023-10-16' })
    const session = await stripe.billingPortal.sessions.create({ customer: data.stripe_customer_id, return_url: returnUrl })
    return json({ url: session.url })
  } catch (e) {
    return errorResponse(e)
  }
})
