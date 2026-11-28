import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'

// The database function has_permission(key) is the source of truth for what the
// signed-in user may do. This only decides what the UI shows; RLS still enforces.
// Answers are cached per user for the session. Until an answer arrives the
// permission reads as false, so restricted controls never flash on screen.

const cache = new Map() // key -> boolean, or a pending Promise<boolean>
let cacheUserId = null

function forUser(userId) {
  if (cacheUserId !== userId) { cache.clear(); cacheUserId = userId }
}

export function checkPermission(userId, key) {
  forUser(userId)
  const hit = cache.get(key)
  if (typeof hit === 'boolean') return Promise.resolve(hit)
  if (hit) return hit
  const pending = supabase.rpc('has_permission', { p_key: key })
    .then(({ data, error }) => {
      if (error) { cache.delete(key); return false } // not cached: retried on next mount
      const ok = data === true
      cache.set(key, ok)
      return ok
    }, () => { cache.delete(key); return false })
  cache.set(key, pending)
  return pending
}

function cachedValue(userId, key) {
  if (cacheUserId !== userId) return undefined
  const hit = cache.get(key)
  return typeof hit === 'boolean' ? hit : undefined
}

// usePermissions(['invoices.view', 'invoices.edit']) -> { can: { 'invoices.view': bool, ... }, loading }
export function usePermissions(keys) {
  const { user } = useAuth()
  const userId = user?.id || null
  const sig = keys.join('|')
  const [resolved, setResolved] = useState({ userId: null, sig: '', values: {} })

  useEffect(() => {
    if (!userId || !sig) return
    let cancelled = false
    const list = sig.split('|')
    Promise.all(list.map(k => checkPermission(userId, k))).then(results => {
      if (!cancelled) setResolved({ userId, sig, values: Object.fromEntries(list.map((k, i) => [k, results[i]])) })
    })
    return () => { cancelled = true }
  }, [userId, sig])

  const fresh = resolved.userId === userId && resolved.sig === sig
  const can = {}
  let loading = false
  for (const k of keys) {
    const v = fresh ? resolved.values[k] : cachedValue(userId, k)
    if (v === undefined) loading = true
    can[k] = v === true
  }
  return { can, loading: !!userId && loading }
}

// usePermission('invoices.view') -> boolean (false while loading)
export function usePermission(key) {
  return usePermissions(key ? [key] : []).can[key] === true
}
