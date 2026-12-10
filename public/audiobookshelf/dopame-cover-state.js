// Expose the same cover-loading result a sighted reader can see, not its contents.
export function coverState(image, base) {
  let url
  try { url = new URL(image.currentSrc || image.src, base) } catch { return null }
  if (url.origin !== new URL(base).origin || !/\/api\/items\/[^/]+\/cover\/?$/.test(url.pathname)) return null
  if (!image.complete) return 'Book cover: loading'
  return image.naturalWidth > 0 && image.naturalHeight > 0
    ? 'Book cover: loaded (' + image.naturalWidth + ' × ' + image.naturalHeight + ' pixels)'
    : 'Book cover: image unavailable'
}

export function exposeCoverState(doc) {
  const update = image => {
    if (image?.tagName !== 'IMG') return
    const name = coverState(image, doc.baseURI)
    if (name && image.getAttribute('aria-label') !== name) image.setAttribute('aria-label', name)
  }
  const refresh = () => {
    if (!/\/item\//.test(doc.location.pathname)) return
    for (const image of doc.images) update(image)
  }
  const onImage = ({ target }) => { if (/\/item\//.test(doc.location.pathname)) update(target) }
  doc.addEventListener('load', onImage, true)
  doc.addEventListener('error', onImage, true)
  refresh()
  return refresh
}
