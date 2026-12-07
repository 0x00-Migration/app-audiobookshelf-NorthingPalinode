async function checkLibrary() {
  const status = document.getElementById('status')
  const retry = document.getElementById('retry')
  retry.hidden = true
  status.textContent = 'Preparing the local audiobook library…'
  const deadline = Date.now() + 180000
  while (Date.now() < deadline) {
    try {
      const response = await fetch('/__dopame/startup', {
        cache: 'no-store',
        signal: AbortSignal.timeout(3000)
      })
      const state = await response.json()
      if (state.phase === 'ready') {
        const destination = new URL(location.href)
        destination.searchParams.set('dopame-ready', '1')
        location.replace(destination.href)
        return
      }
      if (state.phase === 'failed') {
        status.textContent = 'The local library could not start. Close Audiobookshelf and reopen it.'
        return
      }
    } catch {
      // The private backend may be starting between two document loads.
    }
    await new Promise((resolve) => setTimeout(resolve, 450))
  }
  status.textContent = 'The local library is taking longer than expected.'
  retry.hidden = false
}
document.getElementById('retry').addEventListener('click', checkLibrary)
checkLibrary()
