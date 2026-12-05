import './dopame-actions.js'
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
