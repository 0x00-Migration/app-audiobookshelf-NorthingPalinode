import { window as desktopWindow } from 'acde:window'
import { exposeFolderImport } from './dopame-folder-import.js'

desktopWindow.on('beforeclose', async () => {
  let timeout
  try {
    await Promise.race([
      window.dopameSavePlayback?.(),
      new Promise(resolve => { timeout = setTimeout(resolve, 2700) })
    ])
  } finally {
    clearTimeout(timeout)
  }
  return true
})

const address = new URL(location.href)
if (address.searchParams.has('dopame-ready')) {
  address.searchParams.delete('dopame-ready')
  history.replaceState(null, '', address.href)
}

function installFolderImport() {
  exposeFolderImport(
    () => location.pathname.endsWith('/upload') && document.querySelector('input[type="file"]:not([webkitdirectory])'),
    [['downloads', 'Downloads'], ['music', 'Music']], ['mp3', 'm4a', 'm4b', 'ogg', 'opus', 'flac', 'wav']
  )
}
if (document.body) installFolderImport()
else document.addEventListener('DOMContentLoaded', installFolderImport, { once: true })

// Older Dopame sessions may not expose actions. Keep the window bridge active there.
import('./dopame-actions.js').catch((error) => {
  const message = String(error?.message || error)
  if (message.includes('acde:actions') && /not given|not available|unknown/i.test(message)) return
  console.error('Could not register Audiobookshelf actions.', error)
})
