export function listeningPlan(duration, chapters, position, minutes, rate) {
  if (!Number.isFinite(duration) || duration <= 0 || !Number.isFinite(minutes) || minutes < 1 || minutes > 480 ||
      !Number.isFinite(rate) || rate < 0.5 || rate > 3) return null

  const start = Math.min(duration, Math.max(0, Number(position) || 0))
  const end = Math.min(duration, start + minutes * 60 * rate)
  const segments = []
  let cursor = start
  const ordered = chapters.filter((chapter) => Number.isFinite(chapter.start) && Number.isFinite(chapter.end) && chapter.end > chapter.start)
    .slice().sort((first, second) => first.start - second.start)

  for (const chapter of ordered) {
    if (cursor >= end || chapter.start >= end) break
    if (chapter.end <= cursor) continue
    const from = Math.max(cursor, chapter.start)
    const to = Math.min(end, chapter.end)
    if (cursor < from) segments.push({ name: 'Audio between chapters', from: cursor, to: from, complete: true })
    if (from < to) segments.push({ name: chapter.title || 'Untitled chapter', from, to, complete: to >= chapter.end })
    cursor = Math.max(cursor, to)
  }
  if (cursor < end) segments.push({ name: ordered.length ? 'Audio after the last chapter' : 'Audio', from: cursor, to: end, complete: end >= duration })

  return { start, end, remaining: (duration - end) / rate, actualSeconds: (end - start) / rate, segments }
}
