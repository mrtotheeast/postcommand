// Stored file value -> storage path. Pure (no Supabase client), so it can be
// unit tested. The server copy is supabase/functions/_shared/storagePath.ts.

// A stored value is a path. Legacy rows may hold a public URL: take the part after
// /object/public/{bucket}/. Returns null if the value cannot be used.
export function toStoragePath(bucket, value) {
  if (!value || typeof value !== 'string') return null
  const v = value.trim()
  if (!/^https?:\/\//i.test(v)) return v.replace(/^\/+/, '') || null
  const marker = `/object/public/${bucket}/`
  const i = v.indexOf(marker)
  if (i === -1) return null
  const rest = v.slice(i + marker.length).split(/[?#]/)[0]
  try { return decodeURIComponent(rest) || null } catch { return null }
}
