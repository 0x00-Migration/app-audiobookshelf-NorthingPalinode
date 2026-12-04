import { window as desktopWindow } from 'acde:window'

desktopWindow.on('beforeclose', async () => {
  await window.dopameSavePlayback?.()
  return true
})
