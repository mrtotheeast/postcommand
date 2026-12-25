// Pure helpers for slide-based training courses (no database access; unit tested).

let keySeq = 0
// Stable client-side key for list rendering (slides from the database also keep their id).
export function newSlideKey() {
  keySeq += 1
  return `slide-${Date.now().toString(36)}-${keySeq}`
}

export function emptySlide() {
  return { key: newSlideKey(), title: '', body: '', speaker_notes: '' }
}

// Move the slide at `index` by `delta` (-1 up, +1 down). Returns a new array; out of range is a no-op.
export function moveSlide(slides, index, delta) {
  const target = index + delta
  if (index < 0 || index >= slides.length || target < 0 || target >= slides.length) return slides
  const next = slides.slice()
  const [item] = next.splice(index, 1)
  next.splice(target, 0, item)
  return next
}

export function removeSlide(slides, index) {
  if (index < 0 || index >= slides.length) return slides
  return slides.filter((_, i) => i !== index)
}

// Rows to store: positions 1..n in list order, only slides with a title or body.
export function slidesForSave(slides) {
  return slides
    .map(s => ({
      title: (s.title || '').trim(),
      body: (s.body || '').trim(),
      speaker_notes: (s.speaker_notes || '').trim() || null,
      image_path: s.image_path || null,
      video_path: s.video_path || null,
      video_url: s.video_url || null,
    }))
    .filter(s => s.title || s.body)
    .map((s, i) => ({ ...s, position: i + 1 }))
}

// replace_training_slides accepts at most this many slides.
export const MAX_SLIDES = 60

// p_slides for replace_training_slides: only the fields it accepts, in list
// order (the function numbers positions 1..n itself), empty slides dropped.
export function slidesForRpc(slides) {
  return slidesForSave(slides).map(({ title, body, speaker_notes, image_path, video_path, video_url }) =>
    ({ title, body, speaker_notes, image_path, video_path, video_url }))
}

// A course saved before slides existed: show its content as one slide so nothing is lost.
export function slidesFromLegacy(course) {
  const content = (course?.content || '').trim()
  if (!content) return []
  return [{ key: newSlideKey(), title: (course.title || 'Course').trim(), body: content, speaker_notes: '' }]
}

// Plain-text version of the slides (stored in training_course.content for the
// app on main, which only reads content).
export function slidesToText(slides) {
  return slides
    .filter(s => (s.title || '').trim() || (s.body || '').trim())
    .map((s, i) => `${i + 1}. ${(s.title || '').trim()}\n\n${(s.body || '').trim()}`.trim())
    .join('\n\n')
}

// Remove URLs, emails, markdown and bracketed references from AI text; keep "- " bullets.
// Mirrors cleanModelText in supabase/functions/generate-training.
export function cleanModelText(value, max = 1500, multiline = true) {
  let t = String(value ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/\[([^\]]*)\]\((?:[^)]*)\)/g, '$1')
    .replace(/\b(?:https?|ftp):\/\/\S+/gi, '')
    .replace(/\bwww\.[^\s)]+/gi, '')
    .replace(/\b[\w.+-]+@[\w-]+\.[\w.-]+\b/g, '')
    .replace(/\[(?:\d+(?:[,\s-]*\d+)*|[^\]]{0,40}(?:source|ref|citation|note)[^\]]*)\]/gi, '')
    .replace(/\*\*|__|`+/g, '')
  t = t.split('\n').map(line => {
    let l = line.replace(/^\s*#{1,6}\s+/, '')
    l = l.replace(/^\s*[*•]\s+/, '- ').replace(/^\s*\d+[.)]\s+/, '- ')
    return l.replace(/[ \t]+/g, ' ').trimEnd()
  }).join('\n')
  t = multiline
    ? t.replace(/\n{3,}/g, '\n\n').trim()
    // eslint-disable-next-line no-control-regex
    : t.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim()
  return t.length > max ? t.slice(0, max).trimEnd() : t
}

// Editor slides from a generate-training response.
export function slidesFromAi(aiSlides) {
  return (Array.isArray(aiSlides) ? aiSlides : []).map(s => ({
    key: newSlideKey(),
    title: cleanModelText(s?.title, 100, false),
    body: cleanModelText(s?.body, 1500, true),
    speaker_notes: cleanModelText(s?.speaker_notes, 1500, true),
  })).filter(s => s.title || s.body)
}

// Progress after viewing slide `index` (0-based) of `total`.
export function progressPercent(index, total) {
  if (!total || total <= 0) return 0
  const i = Math.min(Math.max(index, 0), total - 1)
  return Math.round(((i + 1) / total) * 100)
}

// Slide to reopen from a stored progress_percentage (inverse of progressPercent).
export function resumeIndex(percent, total) {
  if (!total || total <= 0) return 0
  const p = Math.min(Math.max(Number(percent) || 0, 0), 100)
  return Math.min(Math.max(Math.round((p / 100) * total) - 1, 0), total - 1)
}

// AI-drafted courses must be reviewed before they can be assigned.
export function needsReview(course) {
  return !!course?.ai_drafted && !course?.ai_reviewed_at
}
