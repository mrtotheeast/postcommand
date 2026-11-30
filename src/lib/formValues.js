// Form inputs give '' for an empty field, but Postgres rejects '' for date,
// numeric and uuid columns ("invalid input syntax for type date: \"\"").
// Run those fields through these helpers before every insert or update.

// '' (or whitespace only) becomes null; anything else is returned unchanged.
export function blankToNull(value) {
  return typeof value === 'string' && value.trim() === '' ? null : value
}

// Copy of obj with the listed keys run through blankToNull.
export function blanksToNull(obj, keys) {
  const out = { ...obj }
  for (const k of keys) if (k in out) out[k] = blankToNull(out[k])
  return out
}

// Number from a form field, or null when blank or not a number.
export function numberOrNull(value) {
  const v = blankToNull(value)
  if (v === null || v === undefined) return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}
