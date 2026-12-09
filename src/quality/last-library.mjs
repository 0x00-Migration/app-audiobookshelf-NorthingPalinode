// These per-account IDs are navigation hints, never access grants.
export function chooseLibrary(userId, allowed, fallback, storage) {
  if (!userId || !Array.isArray(allowed)) return fallback
  const key = 'abs.lastLibrary.v1.' + userId
  try {
    const s = storage || globalThis.localStorage
    const id = s.getItem(key)
    if (id && allowed.includes(id)) return id
    if (id) s.removeItem(key)
  } catch { /* Storage may be disabled. */ }
  return fallback
}
export function rememberLibrary(userId, id, storage) {
  if (userId && id) {
    try { (storage || globalThis.localStorage).setItem('abs.lastLibrary.v1.' + userId, id) } catch { /* optional hint */ }
  }
}
