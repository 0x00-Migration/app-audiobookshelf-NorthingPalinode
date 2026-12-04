import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readdir, rm, stat } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { randomUUID } from 'node:crypto'

const packagePath = resolve(process.argv[2] || '.acde')
const profile = await mkdtemp(join(tmpdir(), 'abs-smoke-'))
const data = join(profile, 'data')
const sockets = join(profile, 'sockets')
const socket = join(sockets, '3000.sock')
const base = 'http://localhost/audiobookshelf'
const credentials = { username: 'fixture-admin', password: randomUUID() }
let backend
let token

function request(path, { method = 'GET', json, body, headers = {} } = {}) {
  return fetch(base + path, {
    unix: socket,
    method,
    body: json === undefined ? body : JSON.stringify(json),
    headers: {
      ...(token && { Authorization: 'Bearer ' + token }),
      ...(json !== undefined && { 'Content-Type': 'application/json' }),
      ...headers
    },
    signal: AbortSignal.timeout(7000)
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
}

try {
  const firstStatus = await start()
  assert.equal(firstStatus.isInit, false)
  assert.equal(firstStatus.serverVersion, '2.38.0')
  await checked('/api/libraries', undefined, 401)
  await checked('/init', { method: 'POST', json: { newRoot: { username: credentials.username, password: '' } } }, 400)
  await checked('/init', { method: 'POST', json: { newRoot: credentials } })
  await login()

  const library = await json('/api/libraries', { method: 'POST', json: { name: 'Listening Room', mediaType: 'book', folders: [] } })
  assert.equal(library.folders.length, 1)
  const folder = library.folders[0]
  assert.ok(folder.fullPath.startsWith(join(data, 'libraries') + '/'))
  assert.ok((await stat(folder.fullPath)).isDirectory())
  console.log('PASS password-protected setup and managed library')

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
  await checked('/api/libraries/' + library.id + '/scan', { method: 'POST' })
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
  console.log('PASS multipart upload, scan, embedded cover and three chapters')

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
  await login()
  const renamed = await json(bookPath + '?expanded=1')
  assert.equal(renamed.media.metadata.title, 'Harbor Signal Revised')
  assert.deepEqual(renamed.media.metadata.authors.map(({ name }) => name), ['Avery Coast'])
  assert.deepEqual((await json('/api/collections/' + collection.id)).books.map(({ id }) => id), [book.id])
  assert.equal((await play()).currentTime, 23)
  console.log('PASS byte-exact MP3 Range and persistent playback, metadata and collection after backend restart')
} finally {
  await stop()
  await rm(profile, { recursive: true, force: true })
}
