// Register actions immediately on load; older Dopame sessions without acde:actions keep running.
import('./dopame-actions.js').catch((error) => {
  const message = String(error?.message || error)
  if (message.includes('acde:actions') && /not given|not available|unknown/i.test(message)) return
  console.error('Could not register Audiobookshelf actions.', error)
})

import { window as desktopWindow } from 'acde:window'
import { exposeCoverState } from './dopame-cover-state.js'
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

const iconButtonNames = {
  playlist_add_check: 'Remove from player queue',
  playlist_play: 'Add to player queue',
  collections_bookmark: 'Add to collection',
  more_vert: 'More actions'
}

function nameIconButtons() {
  for (const btn of document.querySelectorAll('button:not([aria-label])')) {
    const label = iconButtonNames[btn.textContent?.trim()]
    if (label) btn.setAttribute('aria-label', label)
  }
}

function installUiHooks() {
  const refreshCovers = exposeCoverState(document)
  exposeFolderImport(
    () => location.pathname.endsWith('/upload') && document.querySelector('input[type="file"]:not([webkitdirectory])'),
    [['downloads', 'Downloads'], ['music', 'Music']], ['mp3', 'm4a', 'm4b', 'ogg', 'opus', 'flac', 'wav']
  )
  nameIconButtons()
  let pending = false
  new MutationObserver(() => {
    if (pending) return
    pending = true
    requestAnimationFrame(() => {
      pending = false
      refreshCovers()
      nameIconButtons()
    })
  }).observe(document.body, { childList: true, subtree: true })
}
if (document.body) installUiHooks()
else document.addEventListener('DOMContentLoaded', installUiHooks, { once: true })
