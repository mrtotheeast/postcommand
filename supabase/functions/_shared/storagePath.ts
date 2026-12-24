// Server copy of src/lib/storagePath.js (kept in step by
// src/lib/storagePath.test.js). No Deno imports, so tests can load it.

// A stored value is a path. Legacy rows may hold a public URL: take the part
// after /object/public/{bucket}/. Returns null if the value cannot be used.
export function toStoragePath(bucket: string, value: unknown): string | null {
  if (!value || typeof value !== 'string') return null
  const v = value.trim()
  if (!/^https?:\/\//i.test(v)) return v.replace(/^\/+/, '') || null
  const marker = `/object/public/${bucket}/`
  const i = v.indexOf(marker)
  if (i === -1) return null
  const rest = v.slice(i + marker.length).split(/[?#]/)[0]
  try { return decodeURIComponent(rest) || null } catch { return null }
}

// deno-lint-ignore no-explicit-any
type Storage = { from: (bucket: string) => { createSignedUrl: (path: string, seconds: number) => Promise<{ data: any; error: any }> } }

// Stored path or legacy public URL -> a signed https URL, or null when there is
// no usable file. Throws when signing fails for a file that should exist.
export async function signedFileUrl(storage: Storage, bucket: string, value: unknown, seconds: number): Promise<string | null> {
  const path = toStoragePath(bucket, value)
  if (!path) return null
  const { data, error } = await storage.from(bucket).createSignedUrl(path, seconds)
  if (error || !data?.signedUrl) throw new Error('Could not sign file URL')
  return /^https:\/\//.test(data.signedUrl) ? data.signedUrl : null
}
