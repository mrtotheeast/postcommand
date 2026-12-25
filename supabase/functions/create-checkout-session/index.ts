// Stripe Checkout (subscription) for the caller's own company.
// Caller must be signed in and a super_admin (same gate as Billing.jsx; no
// billing permission key exists yet). company_id and user_email in the body are
// ignored: the company comes from the caller and the email from their JWT.
// success_url / cancel_url must be on an allowed app origin.
import { requireCaller, requireCompany, HttpError, json, preflight, errorResponse, allowedUrl, APP_ORIGIN } from '../_shared/auth.ts'

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return preflight()
  try {
    const caller = await requireCaller(req)
    const companyId = requireCompany(caller)
    const { data: me } = await caller.userClient.from('user_profile').select('role').eq('id', caller.user.id).maybeSingle()
    if (me?.role !== 'super_admin') throw new HttpError(403, 'Forbidden')

    const body = await req.json().catch(() => ({}))
    const priceId = typeof body?.price_id === 'string' ? body.price_id : ''
    if (!/^price_[A-Za-z0-9]+$/.test(priceId)) throw new HttpError(400, 'price_id required')
    const successUrl = allowedUrl(body?.success_url) || `${APP_ORIGIN}/billing?success=true`
    const cancelUrl  = allowedUrl(body?.cancel_url)  || `${APP_ORIGIN}/billing`

    const stripeKey = Deno.env.get('STRIPE_SECRET_KEY')
    if (!stripeKey) throw new Error('STRIPE_SECRET_KEY not configured')

    // Get or create the Stripe customer for this company
    const { data: sub } = await caller.admin.from('company_subscription').select('stripe_customer_id').eq('company_id', companyId).maybeSingle()
    let customerId = sub?.stripe_customer_id
    if (!customerId) {
      const custRes = await fetch('https://api.stripe.com/v1/customers', {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${stripeKey}`, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ email: caller.email || '', 'metadata[company_id]': companyId }),
      })
      const cust = await custRes.json()
      if (!custRes.ok) throw new Error(cust.error?.message || 'Failed to create Stripe customer')
      customerId = cust.id
      await caller.admin.from('company_subscription').upsert({ company_id: companyId, stripe_customer_id: customerId }, { onConflict: 'company_id' })
    }

    const params = new URLSearchParams({
      customer: customerId,
      mode: 'subscription',
      'line_items[0][price]': priceId,
      'line_items[0][quantity]': '1',
      success_url: successUrl,
      cancel_url: cancelUrl,
      'metadata[company_id]': companyId,
      'subscription_data[metadata][company_id]': companyId,
    })
    const sessionRes = await fetch('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${stripeKey}`, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params,
    })
    const session = await sessionRes.json()
    if (!sessionRes.ok) throw new HttpError(400, session.error?.message || 'Failed to create checkout session')
    return json({ url: session.url })
  } catch (e) {
    return errorResponse(e)
  }
})
