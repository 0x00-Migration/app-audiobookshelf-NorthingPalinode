import { window as desktopWindow } from 'acde:window'

desktopWindow.on('beforeclose', async () => {
  await window.dopameSavePlayback?.()
  return true
})

const address = new URL(location.href)
if (address.searchParams.has('dopame-ready')) {
  address.searchParams.delete('dopame-ready')
  history.replaceState(null, '', address.href)
}

// Older Dopame sessions may not expose actions. Keep the window bridge active there.
import('./dopame-actions.js').catch((error) => {
  const message = String(error?.message || error)
  if (message.includes('acde:actions') && /not given|not available|unknown/i.test(message)) return
  console.error('Could not register Audiobookshelf actions.', error)
})
