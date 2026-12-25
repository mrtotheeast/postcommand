import { describe, it, expect } from 'vitest'
import { moveSlide, removeSlide, slidesForSave, slidesForRpc, MAX_SLIDES, slidesFromLegacy, slidesToText, cleanModelText, slidesFromAi, progressPercent, resumeIndex, needsReview } from './trainingSlides'

const S = (t) => ({ key: t, title: t, body: `${t} body`, speaker_notes: '' })

describe('moveSlide', () => {
  const list = [S('a'), S('b'), S('c')]
  it('moves down and up', () => {
    expect(moveSlide(list, 0, 1).map(s => s.title)).toEqual(['b', 'a', 'c'])
    expect(moveSlide(list, 2, -1).map(s => s.title)).toEqual(['a', 'c', 'b'])
  })
  it('ignores moves past either end and does not mutate', () => {
    expect(moveSlide(list, 0, -1)).toBe(list)
    expect(moveSlide(list, 2, 1)).toBe(list)
    expect(list.map(s => s.title)).toEqual(['a', 'b', 'c'])
  })
})

describe('removeSlide / slidesForSave', () => {
  it('removes by index', () => {
    expect(removeSlide([S('a'), S('b')], 0).map(s => s.title)).toEqual(['b'])
  })
  it('numbers positions 1..n and drops empty slides', () => {
    const rows = slidesForSave([S('a'), { title: ' ', body: '' }, S('c')])
    expect(rows.map(r => [r.position, r.title])).toEqual([[1, 'a'], [2, 'c']])
    expect(rows[0].speaker_notes).toBeNull()
  })
})

describe('slidesForRpc (replace_training_slides payload)', () => {
  it('keeps list order, drops empty slides and sends only accepted fields', () => {
    const payload = slidesForRpc([
      { key: 'k1', id: 'old-id', course_id: 'c', position: 9, title: ' A ', body: 'a', speaker_notes: '', image_path: 'img.png' },
      { key: 'k2', title: '', body: '  ' },
      { key: 'k3', title: 'B', body: 'b', speaker_notes: 'notes' },
    ])
    expect(payload).toEqual([
      { title: 'A', body: 'a', speaker_notes: null, image_path: 'img.png', video_path: null, video_url: null },
      { title: 'B', body: 'b', speaker_notes: 'notes', image_path: null, video_path: null, video_url: null },
    ])
  })
  it('reflects reordering done in the editor', () => {
    const list = [{ title: 'first', body: 'x' }, { title: 'second', body: 'y' }]
    expect(slidesForRpc(moveSlide(list, 1, -1)).map(s => s.title)).toEqual(['second', 'first'])
  })
  it('matches the database limit of 60 slides', () => {
    expect(MAX_SLIDES).toBe(60)
  })
})

describe('legacy content', () => {
  it('becomes one slide', () => {
    const slides = slidesFromLegacy({ title: 'Report Writing', content: 'Line 1\nLine 2' })
    expect(slides).toHaveLength(1)
    expect(slides[0]).toMatchObject({ title: 'Report Writing', body: 'Line 1\nLine 2' })
  })
  it('returns nothing without content', () => {
    expect(slidesFromLegacy({ title: 'x', content: '  ' })).toEqual([])
  })
  it('slidesToText joins numbered slides', () => {
    expect(slidesToText([S('a'), S('b')])).toBe('1. a\n\na body\n\n2. b\n\nb body')
  })
})

describe('cleanModelText', () => {
  it('strips URLs, emails, markdown links and citations', () => {
    const out = cleanModelText('See https://example.com/x and www.test.org or [the guide](http://a.b) [1] [source: OSHA] mail me@x.com', 500, false)
    expect(out).not.toMatch(/https?:|www\.|@|\[|\]/)
    expect(out).toContain('the guide')
  })
  it('keeps "- " bullets, converts other bullets and removes headings and bold', () => {
    const out = cleanModelText('## Heading\n* one\n2. two\n- three\n**bold**', 500, true)
    expect(out).toBe('Heading\n- one\n- two\n- three\nbold')
  })
  it('caps length', () => {
    expect(cleanModelText('x'.repeat(50), 10, false)).toHaveLength(10)
  })
  it('slidesFromAi cleans and drops empty slides', () => {
    const slides = slidesFromAi([{ title: 'Intro https://x.y', body: 'Body', speaker_notes: 'n' }, { title: '', body: '' }])
    expect(slides).toHaveLength(1)
    expect(slides[0].title).toBe('Intro')
  })
})

describe('progress', () => {
  it('computes percent from slide index', () => {
    expect(progressPercent(0, 4)).toBe(25)
    expect(progressPercent(3, 4)).toBe(100)
    expect(progressPercent(0, 0)).toBe(0)
  })
  it('resumeIndex inverts progressPercent for 1 to 12 slides', () => {
    for (let total = 1; total <= 12; total++) {
      for (let i = 0; i < total; i++) expect(resumeIndex(progressPercent(i, total), total)).toBe(i)
    }
  })
  it('resumeIndex clamps odd values', () => {
    expect(resumeIndex(null, 5)).toBe(0)
    expect(resumeIndex(250, 5)).toBe(4)
    expect(resumeIndex(50, 0)).toBe(0)
  })
})

describe('needsReview', () => {
  it('is true only for unreviewed AI drafts', () => {
    expect(needsReview({ ai_drafted: true, ai_reviewed_at: null })).toBe(true)
    expect(needsReview({ ai_drafted: true, ai_reviewed_at: '2026-11-30' })).toBe(false)
    expect(needsReview({ ai_drafted: false })).toBe(false)
  })
})
