import assert from 'node:assert/strict'
import { link, mkdir, mkdtemp, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { listen } from '../src/ingress.js'
import { filePages } from '../public/audiobookshelf/dopame-folder-import.js'
import { listeningPlan } from '../src/quality/plan.mjs'

const files = Array.from({ length: 121 }, (_, i) => ({ kind: 'file', name: 'Book' + String(i).padStart(3, '0') + '.MP3', size: 1 }))
const pages = filePages([...files].reverse().concat([
  { kind: 'file', name: 'large.mp3', size: 32 * 1024 * 1024 + 1 },
  { kind: 'dir', name: 'folder.mp3', size: 0 },
  { kind: 'file', name: 'note.txt', size: 12 }
]), ['mp3'])
assert.deepEqual(pages.map(p => p.length), [60, 60, 1])
assert.deepEqual(pages.flat(), files)
console.log('PASS every supported Downloads file is reachable across three pages')

const packagePath = resolve(process.argv[2] || '.acde')
const profile = await mkdtemp(join(tmpdir(), 'abs-smoke-'))
const data = join(profile, 'data')
const sockets = join(profile, 'sockets')
const socket = join(sockets, '3000.sock')
const base = 'http://localhost/audiobookshelf'
const credentials = { username: 'fixture-admin', password: randomUUID() }
let backend
let token

function request(path, { method = 'GET', json, body, headers = {}, signal = AbortSignal.timeout(7000) } = {}) {
  return fetch(base + path, {
    unix: socket,
    method,
    body: json === undefined ? body : JSON.stringify(json),
    headers: {
      ...(token && { Authorization: 'Bearer ' + token }),
      ...(json !== undefined && { 'Content-Type': 'application/json' }),
      ...headers
    },
    signal
  })
}

async function checked(path, options, status = 200) {
  const response = await request(path, options)
  assert.equal(response.status, status, methodName(options) + ' ' + path + ' returned ' + response.status)
  return response
}

function methodName(options) {
  return options?.method || 'GET'
}

async function json(path, options) {
  return (await checked(path, options)).json()
}

async function waitFor(check, description) {
  const deadline = Date.now() + 25000
  while (Date.now() < deadline) {
    const result = await check()
    if (result) return result
    await Bun.sleep(200)
  }
  throw new Error('Timed out waiting for ' + description)
}

async function start() {
  await mkdir(sockets, { recursive: true, mode: 0o700 })
  backend = Bun.spawn([process.execPath, join(packagePath, 'backend/src/server.js')], {
    env: { ...process.env, ACDE_APP_DATA: data, ACDE_APP_SOCKETS: sockets, PORT: '3000' },
    stdout: 'inherit',
    stderr: 'inherit'
  })
  return waitFor(async () => {
    assert.equal(backend.exitCode, null, 'packaged backend exited early')
    try {
      return await json('/status')
    } catch {
      return null
    }
  }, 'app Unix socket')
}

async function stop() {
  if (!backend) return
  const child = backend
  backend = undefined
  child.kill('SIGTERM')
  const timer = setTimeout(() => child.kill('SIGKILL'), 4000)
  try {
    await child.exited
  } finally {
    clearTimeout(timer)
    await rm(socket, { force: true })
  }
}

async function login() {
  const response = await json('/login', { method: 'POST', json: credentials })
  assert.ok(response.user.accessToken)
  token = response.user.accessToken
  return response
}

async function checkEntryDuringStartup() {
  await mkdir(sockets, { recursive: true, mode: 0o700 })
  const entrySocket = join(sockets, 'entry.sock')
  const upstreamSocket = join(sockets, 'entry-upstream.sock')
  const upstream = createServer((_request, response) => response.end('Audiobookshelf is ready'))
  upstream.listen(upstreamSocket)
  await once(upstream, 'listening')
  let phase = 'starting'
  const close = await listen({
    socket: entrySocket, upstreamSocket, startupDocument: 'Startup page', status: () => ({ phase })
  })
  try {
    const navigate = fetch('http://localhost/audiobookshelf/login', {
      unix: entrySocket, signal: AbortSignal.timeout(2000)
    })
    await Bun.sleep(250)
    phase = 'ready'
    assert.equal(await (await navigate).text(), 'Audiobookshelf is ready')
    console.log('PASS entry navigation waits for a restarting backend')
  } finally {
    close()
    upstream.close()
  }
}

try {
  await checkEntryDuringStartup()
  const firstStatus = await start()
  assert.equal(firstStatus.isInit, false)
  assert.equal(firstStatus.serverVersion, '2.38.0')
  await checked('/api/libraries', undefined, 401)
  await checked('/init', { method: 'POST', json: { newRoot: { username: credentials.username, password: '' } } }, 400)
  await checked('/init', { method: 'POST', json: { newRoot: credentials } })
  await login()

  const library = await json('/api/libraries', { method: 'POST', json: { name: 'Listening Room', mediaType: 'book', folders: [], settings: { disableWatcher: true } } })
  assert.equal(library.folders.length, 1)
  const folder = library.folders[0]
  assert.ok(folder.fullPath.startsWith(join(data, 'libraries') + '/'))
  assert.ok((await stat(folder.fullPath)).isDirectory())
  await checked('/api/settings', { method: 'PATCH', json: { timeFormat: 'h:mm a' } })
  console.log('PASS password-protected setup, managed library and saving a server setting')

  const [release] = await readdir(join(data, 'releases'))
  const fixture = join(profile, 'Harbor Signal.mp3')
  const generated = Bun.spawnSync(['bash', 'tests/make-fixture.sh', fixture], {
    env: { ...process.env, FFMPEG: join(data, 'releases', release, 'bin', 'ffmpeg') },
    stderr: 'inherit'
  })
  assert.equal(generated.exitCode, 0)
  const form = new FormData()
  form.set('title', 'Harbor Signal')
  form.set('library', library.id)
  form.set('folder', folder.id)
  form.set('0', Bun.file(fixture), 'Harbor Signal.mp3')
  await checked('/api/upload', { method: 'POST', body: form })
  const scan = await json('/api/dopame/libraries/' + library.id + '/scan', { method: 'POST' })
  assert.equal(scan.libraryId, library.id)
  assert.ok(scan.finishedAt > 0)
  const [book] = await waitFor(async () => {
    const { results } = await json('/api/libraries/' + library.id + '/items')
    return results.length === 1 && results
  }, 'scanned book')
  const bookPath = '/api/items/' + book.id
  const item = await json(bookPath + '?expanded=1')
  assert.equal(item.media.metadata.title, 'Harbor Signal')
  assert.equal(item.media.metadata.authors[0].name, 'Fixture Author')
  assert.deepEqual(item.media.chapters.map(({ title, start }) => [title, start]), [
    ['Departure', 0], ['Across the bay', 18], ['Landfall', 41]
  ])
  const cover = await checked(bookPath + '/cover?raw=1')
  assert.match(cover.headers.get('content-type'), /^image\//)
  assert.ok((await cover.arrayBuffer()).byteLength > 1000)
  console.log('PASS multipart upload, awaited scan, embedded cover and three chapters')

  const cancellable = await json('/api/libraries', {
    method: 'POST',
    json: { name: 'Cancellation fixture', mediaType: 'book', folders: [], settings: { disableWatcher: true } }
  })
  // The per-account navigation list must follow the server's CURRENT library permissions.
  const reader = { username: 'fixture-reader', password: 'Fixture-only-' + crypto.randomUUID() }
  await checked('/api/users', {method:'POST',json:{...reader,type:'user',isActive:true,permissions:{accessAllLibraries:false},librariesAccessible:[library.id]}})
  const readLogin = () => json('/login', {method:'POST',json:reader})
  const granted = await readLogin()
  assert.deepEqual(granted.accessibleLibraryIds,[library.id])
  assert.equal(granted.userDefaultLibraryId,library.id)
  await checked('/api/users/' + granted.user.id, {method:'PATCH',json:{permissions:{accessAllLibraries:false},librariesAccessible:[cancellable.id]}})
  const switched = await readLogin()
  assert.deepEqual(switched.accessibleLibraryIds,[cancellable.id])
  assert.equal(switched.userDefaultLibraryId,cancellable.id)
  assert.ok(!(switched.accessibleLibraryIds || []).includes(library.id))
  console.log('PASS restricted account restores only the currently granted library, including after reassignment')

  const scanPath = '/api/dopame/libraries/' + cancellable.id + '/scan'
  const initialScan = await json(scanPath, { method: 'POST' })
  const scanFolder = cancellable.folders[0].fullPath
  await Promise.all(Array.from({ length: 80 }, async (_, index) => {
    const bookDirectory = join(scanFolder, 'Cancellation book ' + index)
    await mkdir(bookDirectory)
    await link(fixture, join(bookDirectory, 'Chapter 1.mp3'))
  }))
  const abort = new AbortController()
  const disconnected = assert.rejects(request(scanPath, {
    method: 'POST', signal: AbortSignal.any([abort.signal, AbortSignal.timeout(25000)])
  }), { name: 'AbortError' })
  const scanIsActive = async () => (await json('/api/tasks')).tasks.some(task =>
    task.action === 'library-scan' && task.data.libraryId === cancellable.id
  )
  await waitFor(scanIsActive, 'cancellable scan to start')
  abort.abort()
  await disconnected
  await waitFor(async () => !await scanIsActive(), 'cancelled scanner to stop')
  const afterCancel = await json('/api/libraries/' + cancellable.id)
  assert.equal(afterCancel.lastScan, initialScan.finishedAt, 'cancelled scan must not record completion')
  console.log('PASS aborting the scan request cancels the running scanner without recording completion')

  const feature = '/api/dopame/items/' + book.id
  assert.deepEqual((await json(feature + '/integrity')).tracks, [{ name: 'Harbor Signal.mp3', status: 'ok' }])
  const budget = listeningPlan(145, [{ title: 'Opening', start: 0, end: 90 }, { title: 'Next', start: 90, end: 145 }], 30, 1, 1)
  assert.deepEqual(budget.segments, [{ name: 'Opening', from: 30, to: 90, complete: true }])
  assert.equal(budget.remaining, 55)
  const partial = listeningPlan(200, [{ title: 'Chapter', start: 10, end: 180 }], 0, 1, 1.25)
  assert.deepEqual(partial.segments, [
    { name: 'Audio between chapters', from: 0, to: 10, complete: true },
    { name: 'Chapter', from: 10, to: 75, complete: false }
  ])
  assert.equal(listeningPlan(61, [], 61, 1, 1).segments.length, 0)
  assert.equal(listeningPlan(100, [], 0, 0, 1), null)

  form.set('title', 'Harbor Signal Copy')
  await checked('/api/upload', { method: 'POST', body: form })
  await checked('/api/dopame/libraries/' + library.id + '/scan', { method: 'POST' })
  const books = (await json('/api/libraries/' + library.id + '/items')).results
  const copy = books.find((entry) => entry.id !== book.id)
  assert.ok(copy)
  assert.deepEqual((await json(feature + '/duplicates')).matches.map(({ id }) => id), [copy.id])
  const copyDetail = await json('/api/items/' + copy.id + '?expanded=1')
  const trackToCorrupt = copyDetail.media.audioFiles[0].metadata.path
  await writeFile(trackToCorrupt, new Uint8Array((await stat(trackToCorrupt)).size))
  assert.deepEqual((await json(feature + '/duplicates')).matches, [])
  assert.equal((await json('/api/dopame/items/' + copy.id + '/integrity')).tracks[0].status, 'decode_error')
  console.log('PASS positive and negative integrity checks, exact duplicate detection and listening plan boundaries')

  const play = () => json(bookPath + '/play', {
    method: 'POST',
    json: { mediaPlayer: 'html5', supportedMimeTypes: ['audio/mpeg'], forceDirectPlay: true }
  })
  const session = await play()
  assert.equal(session.playMethod, 0)
  const track = await checked('/public/session/' + session.id + '/track/1', { headers: { Range: 'bytes=1024-2047' } }, 206)
  assert.match(track.headers.get('content-range'), /^bytes 1024-2047\//)
  assert.match(track.headers.get('content-type'), /^audio\/mpeg/)
  assert.deepEqual(Buffer.from(await track.arrayBuffer()), Buffer.from(await Bun.file(fixture).slice(1024, 2048).arrayBuffer()))
  await checked('/api/session/' + session.id + '/sync', {
    method: 'POST', json: { currentTime: 23, timeListened: 6 }
  })

  await checked(bookPath + '/media', {
    method: 'PATCH', json: { metadata: { title: 'Harbor Signal Revised', authors: [{ name: 'Avery Coast' }] } }
  })
  const collection = await json('/api/collections', {
    method: 'POST', json: { name: 'Field Notes', libraryId: library.id, books: [book.id] }
  })
  assert.deepEqual(collection.books.map(({ id }) => id), [book.id])

  await stop()
  assert.equal((await start()).isInit, true)
  // Use the original bearer first: logging in again can hide lost auth state.
  assert.equal((await json(bookPath + '?expanded=1')).id, book.id)
  console.log('PASS original session can read the same book after backend restart without signing in')
  const signedInAfterRestart = await login()
  assert.equal(signedInAfterRestart.serverSettings.timeFormat, 'h:mm a')
  const renamed = await json(bookPath + '?expanded=1')
  assert.equal(renamed.media.metadata.title, 'Harbor Signal Revised')
  assert.deepEqual(renamed.media.metadata.authors.map(({ name }) => name), ['Avery Coast'])
  assert.deepEqual((await json('/api/collections/' + collection.id)).books.map(({ id }) => id), [book.id])
  assert.equal((await play()).currentTime, 23)
  const history = await json(feature + '/history')
  assert.deepEqual(history.current, { title: 'Harbor Signal Revised', authors: ['Avery Coast'] })
  assert.deepEqual(history.revisions[0].metadata, { title: 'Harbor Signal', authors: ['Fixture Author'] })
  await checked(feature + '/history/' + history.revisions[0].id + '/restore', { method: 'POST' })
  const restored = await json(feature + '/history')
  assert.deepEqual(restored.current, history.revisions[0].metadata)
  assert.deepEqual(restored.revisions[0].metadata, history.current)
  console.log('PASS metadata history, restore and recoverability after restart')
  console.log('PASS byte-exact MP3 Range and persistent playback, metadata, collection and server setting after backend restart')
} finally {
  await stop()
  await rm(profile, { recursive: true, force: true })
}
