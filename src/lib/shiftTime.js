// Shift start and end as full timestamps, built from local wall-clock parts in
// one time zone. Every screen that creates or edits a shift goes through
// buildShiftTimes, so an overnight shift (end time-of-day at or before the
// start) always ends on the next calendar day and DST nights get their real
// length (7 or 9 hours for an 11 PM to 7 AM shift), never "start + 24h".

// The zone shifts are entered in. PostCommand has no per-company time zone
// setting yet, and every schedule screen displays times in the browser's zone,
// so creation uses the same zone. Swap this one function if a company setting
// is added.
export function appTimeZone() {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' } catch { return 'UTC' }
}

const pad = n => String(n).padStart(2, '0')
const fmtCache = new Map()
function partsFormatter(timeZone) {
  if (!fmtCache.has(timeZone)) {
    fmtCache.set(timeZone, new Intl.DateTimeFormat('en-US', {
      timeZone, hourCycle: 'h23',
      year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
    }))
  }
  return fmtCache.get(timeZone)
}

// Wall-clock parts of an instant in a zone: { y, m, d, hh, mm }.
export function zonedParts(instant, timeZone = appTimeZone()) {
  const out = {}
  for (const p of partsFormatter(timeZone).formatToParts(new Date(instant))) out[p.type] = p.value
  return { y: +out.year, m: +out.month, d: +out.day, hh: +out.hour % 24, mm: +out.minute }
}

function offsetMs(instantMs, timeZone) {
  const p = zonedParts(instantMs, timeZone)
  const asUtc = Date.UTC(p.y, p.m - 1, p.d, p.hh, p.mm)
  return asUtc - Math.floor(instantMs / 60000) * 60000
}

// Local wall-clock time in a zone -> the instant. In the hour skipped by a
// spring-forward change the time moves forward (2:30 AM becomes 3:30 AM); in
// the hour repeated by a fall-back change the first (earlier) one is used.
export function zonedToInstant({ y, m, d, hh, mm }, timeZone = appTimeZone()) {
  const wall = Date.UTC(y, m - 1, d, hh, mm)
  const DAY = 86400000
  const before = wall - offsetMs(wall - DAY, timeZone)
  const after  = wall - offsetMs(wall + DAY, timeZone)
  const matches = t => { const p = zonedParts(t, timeZone); return Date.UTC(p.y, p.m - 1, p.d, p.hh, p.mm) === wall }
  const valid = [before, after].filter(matches).sort((a, b) => a - b)
  return new Date(valid.length ? valid[0] : before)
}

// "YYYY-MM-DD" plus n calendar days (no time zone involved).
export function addDays(dateStr, n) {
  const [y, m, d] = String(dateStr).split('-').map(Number)
  const t = new Date(Date.UTC(y, m - 1, d + n))
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`
}

// The calendar date ("YYYY-MM-DD") of an instant in the zone.
export function dateKey(instant, timeZone = appTimeZone()) {
  const p = zonedParts(instant, timeZone)
  return `${p.y}-${pad(p.m)}-${pad(p.d)}`
}

// Build a shift from a start date and two times of day ("HH", "MM" strings or
// numbers). Returns { start, end, overnight, same, valid }.
//   same:      end time equals start time (rejected by the forms)
//   overnight: end time-of-day is before the start, so it ends the next day
//   valid:     the date and times parsed
export function buildShiftTimes({ date, sh, sm, eh, em }, timeZone = appTimeZone()) {
  const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date || ''))
  const nums = [sh, sm, eh, em].map(v => (v === '' || v == null ? NaN : Number(v)))
  const [h1, m1, h2, m2] = nums
  const okTime = nums.every(Number.isInteger) && h1 >= 0 && h1 < 24 && h2 >= 0 && h2 < 24 && m1 >= 0 && m1 < 60 && m2 >= 0 && m2 < 60
  if (!dm || !okTime) {
    const bad = new Date(NaN)
    return { start: bad, end: bad, overnight: false, same: false, valid: false }
  }
  const same = h1 === h2 && m1 === m2
  const overnight = !same && (h2 * 60 + m2) < (h1 * 60 + m1)
  const endDate = overnight ? addDays(date, 1) : date
  const [ey, emo, ed] = endDate.split('-').map(Number)
  const start = zonedToInstant({ y: +dm[1], m: +dm[2], d: +dm[3], hh: h1, mm: m1 }, timeZone)
  const end = zonedToInstant({ y: ey, m: emo, d: ed, hh: h2, mm: m2 }, timeZone)
  return { start, end, overnight, same, valid: true }
}

// Existing shift -> the date and times its form shows (in the same zone).
export function shiftFormTimes(shift, timeZone = appTimeZone()) {
  const st = zonedParts(shift.start_time, timeZone)
  const en = zonedParts(shift.end_time, timeZone)
  return { date: `${st.y}-${pad(st.m)}-${pad(st.d)}`, sh: pad(st.hh), sm: pad(st.mm), eh: pad(en.hh), em: pad(en.mm) }
}

// Hours between start and end, or null when either is missing or the end is
// not after the start (a bad row; callers show it rather than count it).
export function shiftHours(startTime, endTime) {
  if (!startTime || !endTime) return null
  const ms = new Date(endTime) - new Date(startTime)
  return Number.isFinite(ms) && ms > 0 ? ms / 3600000 : null
}
