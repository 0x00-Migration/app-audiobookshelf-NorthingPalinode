import { spawn } from 'node:child_process'
import { connect } from 'node:net'
import { access, mkdir, mkdtemp, readFile, rename, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'
import { listen } from './ingress.js'

const data = process.env.ACDE_APP_DATA
const sockets = process.env.ACDE_APP_SOCKETS
if (!data || !sockets || process.platform !== 'linux' || process.arch !== 'x64') {
  throw new Error('Audiobookshelf requires the Linux x86_64 Dopame runtime and its private app directories.')
}

const assets = fileURLToPath(new URL('../runtime-assets/', import.meta.url))
const packageName = 'audiobookshelf-linux-x64'
const archive = join(assets, packageName + '.tar.gz')
const digest = (await readFile(join(assets, packageName + '.sha256'), 'utf8')).trim()
if (!/^[a-f0-9]{64}$/.test(digest)) throw new Error('Invalid Audiobookshelf package identifier.')

const releases = join(data, 'releases')
const release = join(releases, digest)
const config = join(data, 'config')
const metadata = join(data, 'metadata')
const libraries = join(data, 'libraries')
const socket = join(sockets, (process.env.PORT || '3000') + '.sock')
const upstreamSocket = join(sockets, 'abs.sock')
const startupDocument = await readFile(new URL('./startup.html', import.meta.url))

let child
let stopping = false
let phase = 'starting'
const close = await listen({ socket, upstreamSocket, startupDocument, status: () => ({ phase }) })
function stopChild() {
  const running = child
  if (!running?.pid) return
  const deadline = setTimeout(() => running.kill('SIGKILL'), 2000)
  deadline.unref()
  running.once('exit', () => clearTimeout(deadline))
  running.kill('SIGINT')
}

function stop() {
  if (stopping) return
  stopping = true
  close()
  stopChild()
}
process.once('SIGINT', stop)
process.once('SIGTERM', stop)

function run(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const running = spawn(command, args, { stdio: 'inherit', ...options })
    child = running
    running.once('error', (error) => {
      child = undefined
      reject(error)
    })
    running.once('exit', (code, signal) => {
      child = undefined
      if (code === 0 || stopping) resolve()
      else reject(new Error(`${command} exited with ${signal || code}`))
    })
  })
}

async function installRelease() {
  const entry = join(release, 'app', 'dist-server', 'index.js')
  try {
    await access(entry)
    return
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }

  const temporary = await mkdtemp(join(releases, '.extract-'))
  try {
    await run('tar', ['-xzf', archive, '--no-same-owner', '-C', temporary])
    if (stopping) return
    try {
      await rename(temporary, release)
    } catch (error) {
      if (!['ENOTEMPTY', 'EEXIST'].includes(error.code)) throw error
      await access(entry)
    }
  } finally {
    await rm(temporary, { recursive: true, force: true })
  }
}

async function initialize() {
  await Promise.all([config, metadata, libraries, releases].map((path) => mkdir(path, { recursive: true, mode: 0o700 })))
  await installRelease()
  if (stopping) return

  const server = run(join(release, 'bin', 'node'), [join(release, 'app', 'dist-server', 'index.js')], {
    cwd: join(release, 'app'),
    env: {
      ...process.env,
      NODE_ENV: 'production',
      LD_LIBRARY_PATH: [join(release, 'lib'), process.env.LD_LIBRARY_PATH].filter(Boolean).join(':'),
      SOURCE: 'dopame',
      SKIP_BINARIES_CHECK: '1',
      CONFIG_PATH: config,
      METADATA_PATH: metadata,
      DOPAME_LIBRARY_ROOT: libraries,
      FFMPEG_PATH: join(release, 'bin', 'ffmpeg'),
      FFPROBE_PATH: join(release, 'bin', 'ffprobe'),
      ROUTER_BASE_PATH: '/audiobookshelf',
      HOST: 'unix/' + upstreamSocket
    }
  })

  async function waitForBackend() {
    const deadline = Date.now() + 120000
    while (!stopping && phase === 'starting' && Date.now() < deadline) {
      const ready = await new Promise((resolve) => {
        const probe = connect(upstreamSocket)
        probe.once('connect', () => {
          probe.destroy()
          resolve(true)
        })
        probe.once('error', () => resolve(false))
        probe.setTimeout(1000, () => {
          probe.destroy()
          resolve(false)
        })
      })
      if (ready && !stopping && phase === 'starting') {
        phase = 'ready'
        return
      }
      await delay(100)
    }
    if (!stopping && phase === 'starting') throw new Error('Audiobookshelf did not accept a private socket connection.')
  }

  await Promise.race([waitForBackend(), server])
  await server
  if (!stopping) throw new Error('Audiobookshelf stopped while the window was open.')
}

try {
  await initialize()
} catch (error) {
  if (!stopping) {
    phase = 'failed'
    stopChild()
    console.error('[Audiobookshelf] ' + error.message)
  }
}
