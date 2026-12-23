import { describe, it, expect } from 'vitest'
import { buildShiftTimes, shiftFormTimes, shiftHours, zonedToInstant, addDays, dateKey } from './shiftTime'

const NY = 'America/New_York'
const iso = d => d.toISOString()
const hours = ({ start, end }) => (end - start) / 3600000

describe('buildShiftTimes (America/New_York)', () => {
  it('11:00 PM to 7:00 AM ends the next morning, 8 hours', () => {
    const t = buildShiftTimes({ date: '2026-12-22', sh: '23', sm: '00', eh: '07', em: '00' }, NY)
    expect(iso(t.start)).toBe('2026-12-23T04:00:00.000Z')
    expect(iso(t.end)).toBe('2026-12-23T12:00:00.000Z')
    expect(t.overnight).toBe(true)
    expect(hours(t)).toBe(8)
  })

  it('3:00 PM to 11:00 PM stays on the same day', () => {
    const t = buildShiftTimes({ date: '2026-12-22', sh: '15', sm: '00', eh: '23', em: '00' }, NY)
    expect(iso(t.start)).toBe('2026-12-22T20:00:00.000Z')
    expect(iso(t.end)).toBe('2026-12-23T04:00:00.000Z')
    expect(t.overnight).toBe(false)
    expect(hours(t)).toBe(8)
  })

  it('12:00 AM to 8:00 AM is the same calendar day', () => {
    const t = buildShiftTimes({ date: '2026-12-22', sh: '00', sm: '00', eh: '08', em: '00' }, NY)
    expect(iso(t.start)).toBe('2026-12-22T05:00:00.000Z')
    expect(iso(t.end)).toBe('2026-12-22T13:00:00.000Z')
    expect(t.overnight).toBe(false)
    expect(hours(t)).toBe(8)
  })

  it('spring forward (Mar 8 2026): 11 PM to 7 AM is 7 real hours', () => {
    const t = buildShiftTimes({ date: '2026-03-07', sh: '23', sm: '00', eh: '07', em: '00' }, NY)
    expect(iso(t.start)).toBe('2026-03-08T04:00:00.000Z')   // 11 PM EST
    expect(iso(t.end)).toBe('2026-03-08T11:00:00.000Z')     // 7 AM EDT
    expect(hours(t)).toBe(7)
  })

  it('fall back (Nov 1 2026): 11 PM to 7 AM is 9 real hours', () => {
    const t = buildShiftTimes({ date: '2026-10-31', sh: '23', sm: '00', eh: '07', em: '00' }, NY)
    expect(iso(t.start)).toBe('2026-11-01T03:00:00.000Z')   // 11 PM EDT
    expect(iso(t.end)).toBe('2026-11-01T12:00:00.000Z')     // 7 AM EST
    expect(hours(t)).toBe(9)
  })

  it('a shift that starts on the DST day itself keeps its wall-clock times', () => {
    const t = buildShiftTimes({ date: '2026-03-08', sh: '08', sm: '00', eh: '16', em: '00' }, NY)
    expect(iso(t.start)).toBe('2026-03-08T12:00:00.000Z')
    expect(hours(t)).toBe(8)
  })

  it('end equal to start is flagged, not turned into a 24-hour shift', () => {
    const t = buildShiftTimes({ date: '2026-12-22', sh: '08', sm: '00', eh: '08', em: '00' }, NY)
    expect(t.same).toBe(true)
    expect(t.overnight).toBe(false)
  })

  it('rejects a missing date or bad time', () => {
    expect(buildShiftTimes({ date: '', sh: '08', sm: '00', eh: '16', em: '00' }, NY).valid).toBe(false)
    expect(buildShiftTimes({ date: '2026-12-22', sh: '25', sm: '00', eh: '16', em: '00' }, NY).valid).toBe(false)
  })

  it('the old same-day bug is gone: end is never before start', () => {
    for (const [sh, eh] of [['23', '07'], ['22', '06'], ['18', '02'], ['12', '00'], ['00', '00']]) {
      const t = buildShiftTimes({ date: '2026-12-22', sh, sm: '00', eh, em: '00' }, NY)
      if (!t.same) expect(t.end > t.start).toBe(true)
    }
  })
})

describe('editing an existing overnight shift', () => {
  const stored = { start_time: '2026-12-23T04:00:00+00:00', end_time: '2026-12-23T12:00:00+00:00' }

  it('loads back as Dec 22, 23:00 to 07:00', () => {
    expect(shiftFormTimes(stored, NY)).toEqual({ date: '2026-12-22', sh: '23', sm: '00', eh: '07', em: '00' })
  })

  it('saving unchanged gives the same timestamps', () => {
    const t = buildShiftTimes(shiftFormTimes(stored, NY), NY)
    expect(iso(t.start)).toBe('2026-12-23T04:00:00.000Z')
    expect(iso(t.end)).toBe('2026-12-23T12:00:00.000Z')
  })

  it('changing only the end time keeps it overnight', () => {
    const t = buildShiftTimes({ ...shiftFormTimes(stored, NY), eh: '09' }, NY)
    expect(iso(t.end)).toBe('2026-12-23T14:00:00.000Z')
    expect(hours(t)).toBe(10)
  })

  it('moving it to the DST night recomputes the real length', () => {
    const t = buildShiftTimes({ ...shiftFormTimes(stored, NY), date: '2026-10-31' }, NY)
    expect(hours(t)).toBe(9)
  })
})

describe('helpers', () => {
  it('zonedToInstant: skipped hour moves forward, repeated hour takes the first', () => {
    expect(iso(zonedToInstant({ y: 2026, m: 3, d: 8, hh: 2, mm: 30 }, NY))).toBe('2026-03-08T07:30:00.000Z')  // 3:30 AM EDT
    expect(iso(zonedToInstant({ y: 2026, m: 11, d: 1, hh: 1, mm: 30 }, NY))).toBe('2026-11-01T05:30:00.000Z') // 1:30 AM EDT
  })
  it('addDays crosses month and year ends', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2026-02-28', 1)).toBe('2026-03-01')
  })
  it('dateKey uses the zone, not UTC', () => {
    expect(dateKey('2026-12-23T03:00:00Z', NY)).toBe('2026-12-22')
  })
  it('shiftHours ignores rows whose end is not after the start', () => {
    expect(shiftHours('2026-12-23T04:00:00Z', '2026-12-23T12:00:00Z')).toBe(8)
    expect(shiftHours('2026-12-23T04:00:00Z', '2026-12-22T12:00:00Z')).toBeNull()
    expect(shiftHours(null, '2026-12-22T12:00:00Z')).toBeNull()
  })
})
