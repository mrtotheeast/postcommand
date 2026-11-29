import { createElement, useEffect, useState } from 'react'
import { supabase } from './supabase'
import { useToast } from '../components/ui/Toast'

// Sensitive files are stored by PATH, never by public URL. A signed URL (default
// 300 seconds) is created only when the file is about to be shown or opened.
// Works with public and private buckets. Signed URLs are never logged or cached
// outside the component that is showing the file.
//
// Path convention: the first folder is ALWAYS the company id. Storage policies
// depend on it, so build paths only with buildPath().

export const BUCKETS = {
  EMPLOYEE_DOCUMENTS:  'employee-documents',
  HR_DOCUMENTS:        'hr-documents',
  EMPLOYEE_SIGNATURES: 'employee-signatures',
  TIMESHEET_PHOTOS:    'timesheet-photos',
  CLIENT_CONTRACTS:    'client-contracts',
}

export const SIGNED_URL_SECONDS = 300

// Original name lowercased, spaces to dashes, only a-z 0-9 . - _ kept.
export function safeFilename(name) {
  const cleaned = String(name || '').toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9._-]/g, '')
  return cleaned.replace(/^[.-]+/, '') || 'file'
}

function segment(value, label) {
  const v = String(value ?? '').trim()
  if (!v || v.includes('/') || v === '.' || v === '..') throw new Error(`Cannot build a storage path: ${label} is missing or invalid.`)
  return v
}

function newId() {
  return globalThis.crypto?.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

// parts: { companyId, employeeId, clientId, kind ('medical' | 'general'), filename }
export function buildPath(bucket, parts = {}) {
  const company = segment(parts.companyId, 'company id')
  const id = newId()
  switch (bucket) {
    case BUCKETS.EMPLOYEE_DOCUMENTS: {
      const kind = parts.kind === 'medical' ? 'medical' : 'general'
      return `${company}/${segment(parts.employeeId, 'employee id')}/${kind}/${id}-${safeFilename(parts.filename)}`
    }
    case BUCKETS.HR_DOCUMENTS:
      return `${company}/${id}-${safeFilename(parts.filename)}`
    case BUCKETS.EMPLOYEE_SIGNATURES:
      return `${company}/${segment(parts.employeeId, 'employee id')}/${id}.png`
    case BUCKETS.TIMESHEET_PHOTOS:
      return `${company}/${segment(parts.employeeId, 'employee id')}/${id}.jpg`
    case BUCKETS.CLIENT_CONTRACTS:
      return `${company}/${segment(parts.clientId, 'client id')}/${id}-${safeFilename(parts.filename)}`
    default:
      throw new Error(`Unknown storage bucket: ${bucket}`)
  }
}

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

// Plain-language message for a storage error.
export function storageErrorMessage(error, action = 'open') {
  const msg = String(error?.message || error?.error || '')
  const status = String(error?.statusCode || error?.status || '')
  if (/row-level security|not authorized|unauthorized|permission|forbidden/i.test(msg) || status === '403' || status === '401') {
    return action === 'upload' ? 'You do not have permission to upload this file.' : 'You do not have permission to open this file.'
  }
  if (/not found|no such/i.test(msg) || status === '404') return 'File unavailable. It may have been moved or deleted.'
  if (/too large|payload/i.test(msg) || status === '413') return 'This file is too large to upload.'
  return action === 'upload' ? 'The file could not be uploaded. Please try again.' : 'The file could not be opened. Please try again.'
}

// Returns { path, error }. error is a user-facing message.
export async function uploadFile(bucket, path, file, { contentType } = {}) {
  try {
    const { data, error } = await supabase.storage.from(bucket).upload(path, file, {
      upsert: false,
      contentType: contentType || file?.type || 'application/octet-stream',
    })
    if (error) return { path: null, error: storageErrorMessage(error, 'upload') }
    return { path: data?.path || path, error: null }
  } catch (e) {
    return { path: null, error: storageErrorMessage(e, 'upload') }
  }
}

// Returns { url, error }. Accepts a path or a legacy public URL.
export async function getSignedUrl(bucket, pathOrUrl, seconds = SIGNED_URL_SECONDS) {
  const path = toStoragePath(bucket, pathOrUrl)
  if (!path) return { url: null, error: 'File unavailable.' }
  try {
    const { data, error } = await supabase.storage.from(bucket).createSignedUrl(path, seconds)
    if (error || !data?.signedUrl) return { url: null, error: storageErrorMessage(error, 'open') }
    return { url: data.signedUrl, error: null }
  } catch (e) {
    return { url: null, error: storageErrorMessage(e, 'open') }
  }
}

const unavailableStyle = { fontSize: '11px', color: 'var(--text-muted)', fontStyle: 'italic' }

// A button that creates a signed URL on click and opens it in a new tab.
// The tab is opened before the request so popup blockers allow it.
export function SignedLink({ bucket, path, children = 'View', style, title, onClick }) {
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  if (!toStoragePath(bucket, path)) return createElement('span', { style: unavailableStyle }, 'File unavailable')

  async function open(e) {
    e?.preventDefault?.(); e?.stopPropagation?.()
    onClick?.(e)
    if (busy) return
    setBusy(true)
    const win = window.open('', '_blank')
    const { url, error } = await getSignedUrl(bucket, path)
    setBusy(false)
    if (error) { win?.close(); toast(error, 'error'); return }
    if (win) { win.opener = null; win.location.href = url } else { window.location.assign(url) }
  }

  return createElement('button', {
    type: 'button', onClick: open, disabled: busy, title,
    style: { cursor: busy ? 'wait' : 'pointer', opacity: busy ? 0.6 : 1, ...style },
  }, children)
}

// Signed URL for a file that is displayed inline (e.g. a photo in an opened record).
// Fetched when the component mounts; the URL lives only in this component's state.
export function useSignedUrl(bucket, pathOrUrl, seconds = SIGNED_URL_SECONDS) {
  const [result, setResult] = useState({ key: null, url: null, error: null })
  const key = pathOrUrl ? `${bucket}:${pathOrUrl}` : null
  useEffect(() => {
    if (!key) return
    let cancelled = false
    getSignedUrl(bucket, pathOrUrl, seconds).then(r => { if (!cancelled) setResult({ key, ...r }) })
    return () => { cancelled = true }
  }, [key, bucket, pathOrUrl, seconds])
  if (!key) return { url: null, error: null, loading: false }
  if (result.key !== key) return { url: null, error: null, loading: true }
  return { url: result.url, error: result.error, loading: false }
}

// An <img> loaded through a signed URL. Shows "File unavailable" if it cannot be loaded.
export function SignedImage({ bucket, path, alt = '', style, onClick }) {
  const { url, error, loading } = useSignedUrl(bucket, path)
  if (loading) return createElement('span', { style: unavailableStyle }, 'Loading...')
  if (error || !url) return createElement('span', { style: unavailableStyle }, error === 'File unavailable.' || !error ? 'File unavailable' : error)
  return createElement('img', { src: url, alt, style, onClick })
}
