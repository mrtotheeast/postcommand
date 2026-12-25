import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { toStoragePath } from './storagePath'
import { toStoragePath as serverToStoragePath, signedFileUrl } from '../../supabase/functions/_shared/storagePath.ts'

const createSignedUrl = vi.fn()
vi.mock('./supabase', () => ({ supabase: { storage: { from: () => ({ createSignedUrl }) } } }))
const { getSignedUrl, BUCKETS, SIGNED_URL_SECONDS } = await import('./storageFiles')

const BASE = 'https://abcdefghijklmnopqrst.supabase.co/storage/v1/object/public/dar-pdfs/'
const FILE = 'dar_6f1c2a7e-0000-4000-8000-000000000001_1766500000000.pdf'
const read = rel => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8')

describe('stored value -> storage path', () => {
  it('a path is returned as is (leading slashes dropped)', () => {
    expect(toStoragePath('dar-pdfs', FILE)).toBe(FILE)
    expect(toStoragePath('dar-pdfs', `/${FILE}`)).toBe(FILE)
    expect(toStoragePath('dar-pdfs', `  ${FILE}  `)).toBe(FILE)
  })
  it('an old public URL becomes the path', () => {
    expect(toStoragePath('dar-pdfs', BASE + FILE)).toBe(FILE)
    expect(toStoragePath('dar-pdfs', `${BASE}${FILE}?download=1#x`)).toBe(FILE)
    expect(toStoragePath('dar-pdfs', `${BASE}folder/a%20b.pdf`)).toBe('folder/a b.pdf')
  })
  it('refuses URLs that are not a public URL for this bucket', () => {
    expect(toStoragePath('dar-pdfs', BASE.replace('dar-pdfs', 'invoices') + FILE)).toBeNull()
    expect(toStoragePath('dar-pdfs', `https://abcdefghijklmnopqrst.supabase.co/storage/v1/object/sign/dar-pdfs/${FILE}?token=t`)).toBeNull()
    expect(toStoragePath('dar-pdfs', 'https://example.com/file.pdf')).toBeNull()
    expect(toStoragePath('dar-pdfs', `${BASE}%E0%A4%A`)).toBeNull()
  })
  it('empty values give null', () => {
    for (const v of [null, undefined, '', '   ', '/', 42]) expect(toStoragePath('dar-pdfs', v)).toBeNull()
  })
  it('the edge-function copy gives the same answers', () => {
    const cases = [FILE, `/${FILE}`, BASE + FILE, `${BASE}${FILE}?x=1`, `${BASE}a%20b.pdf`, 'https://example.com/x.pdf', '', null, `${BASE}%E0%A4%A`]
    for (const v of cases) expect(serverToStoragePath('dar-pdfs', v)).toBe(toStoragePath('dar-pdfs', v))
  })
})

describe('storage path -> signed URL', () => {
  function fakeStorage(result) {
    const calls = []
    return { calls, from: bucket => ({ createSignedUrl: async (path, seconds) => { calls.push([bucket, path, seconds]); return result } }) }
  }
  const SIGNED = { data: { signedUrl: `https://abcdefghijklmnopqrst.supabase.co/storage/v1/object/sign/dar-pdfs/${FILE}?token=t` }, error: null }

  it('send-dar: signs a stored path for 72 hours', async () => {
    const st = fakeStorage(SIGNED)
    await expect(signedFileUrl(st, 'dar-pdfs', FILE, 72 * 3600)).resolves.toBe(SIGNED.data.signedUrl)
    expect(st.calls).toEqual([['dar-pdfs', FILE, 259200]])
  })
  it('send-dar: signs the path inside an old public URL', async () => {
    const st = fakeStorage(SIGNED)
    await signedFileUrl(st, 'dar-pdfs', BASE + FILE, 60)
    expect(st.calls[0][1]).toBe(FILE)
  })
  it('send-dar: no file means no link and no signing call', async () => {
    const st = fakeStorage(SIGNED)
    await expect(signedFileUrl(st, 'dar-pdfs', null, 60)).resolves.toBeNull()
    await expect(signedFileUrl(st, 'dar-pdfs', 'https://example.com/x.pdf', 60)).resolves.toBeNull()
    expect(st.calls).toEqual([])
  })
  it('send-dar: a failed signature throws; a non-https result is dropped', async () => {
    await expect(signedFileUrl(fakeStorage({ data: null, error: { message: 'Object not found' } }), 'dar-pdfs', FILE, 60)).rejects.toThrow()
    await expect(signedFileUrl(fakeStorage({ data: { signedUrl: 'http://insecure/x' }, error: null }), 'dar-pdfs', FILE, 60)).resolves.toBeNull()
  })

  beforeEach(() => createSignedUrl.mockReset())
  it('app: the PDF button signs the path for 5 minutes, also for old public URLs', async () => {
    createSignedUrl.mockResolvedValue(SIGNED)
    expect(BUCKETS.DAR_PDFS).toBe('dar-pdfs')
    expect(SIGNED_URL_SECONDS).toBe(300)
    await expect(getSignedUrl(BUCKETS.DAR_PDFS, BASE + FILE)).resolves.toEqual({ url: SIGNED.data.signedUrl, error: null })
    expect(createSignedUrl).toHaveBeenCalledWith(FILE, 300)
  })
  it('app: a refused signature shows a plain message', async () => {
    createSignedUrl.mockResolvedValue({ data: null, error: { message: 'new row violates row-level security policy', statusCode: '403' } })
    await expect(getSignedUrl(BUCKETS.DAR_PDFS, FILE)).resolves.toEqual({ url: null, error: 'You do not have permission to open this file.' })
  })
})

describe('dar-pdfs wiring', () => {
  it('generate-dar-pdf stores the path, not a public URL', () => {
    const src = read('../../supabase/functions/generate-dar-pdf/index.ts')
    expect(src).not.toMatch(/getPublicUrl/)
    expect(src).toMatch(/\.update\(\{ pdf_url: fileName \}\)/)
  })
  it('send-dar signs the link for 72 hours and keeps the https check', () => {
    const src = read('../../supabase/functions/send-dar/index.ts')
    expect(src).toContain('const EMAIL_LINK_SECONDS = 72 * 60 * 60')
    expect(src).toMatch(/signedFileUrl\(supabase\.storage, 'dar-pdfs', dar\.pdf_url, EMAIL_LINK_SECONDS\)/)
    expect(src).toMatch(/signedPdf && \/\^https:\\\/\\\/\/\.test\(signedPdf\)/)
  })
  it('no screen links straight to a DAR pdf_url', () => {
    for (const f of ['../pages/dar/DAR.jsx', '../pages/inbox/Inbox.jsx']) {
      const src = read(f)
      expect(src).not.toMatch(/href=\{[a-zA-Z]+\.pdf_url\}/)
      expect(src).toMatch(/<SignedLink bucket=\{BUCKETS\.DAR_PDFS\} path=\{[a-zA-Z]+\.pdf_url\}/)
    }
  })
  it('the read policy matches path-style and old public-URL values through the dar row', () => {
    const sql = read('../../supabase/migrations/20261224000000_dar_pdfs_read_policy.sql')
    expect(sql).toMatch(/create policy "dar pdf readers"\s+on storage\.objects\s+for select\s+to authenticated/)
    expect(sql).toContain('drop policy if exists "dar pdf readers can read their reports" on storage.objects;')
    expect(sql).toContain("bucket_id = 'dar-pdfs'")
    expect(sql).toContain('from public.dar d')
    expect(sql).toContain('d.pdf_url = storage.objects.name')
    expect(sql).toContain("split_part(d.pdf_url, '/object/public/dar-pdfs/', 2)")
  })
})
