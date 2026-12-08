import { spawn } from 'node:child_process'
import { connect } from 'node:net'
import { closeSync, existsSync, openSync, readSync } from 'node:fs'
import { access, chmod, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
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


function elfInterp(filePath) {
  try {
    const fd = openSync(filePath, 'r')
    try {
      const head = Buffer.alloc(64)
      if (readSync(fd, head, 0, 64, 0) < 64) return null
      if (head[0] !== 0x7f || head[1] !== 0x45 || head[2] !== 0x4c || head[3] !== 0x46) return null
      const phoff = Number(head.readBigUInt64LE(32))
      const phentsize = head.readUInt16LE(54)
      const phnum = head.readUInt16LE(56)
      const ph = Buffer.alloc(phentsize * phnum)
      readSync(fd, ph, 0, ph.length, phoff)
      for (let i = 0; i < phnum; i++) {
        const off = i * phentsize
        if (ph.readUInt32LE(off) === 3) {
          const foff = Number(ph.readBigUInt64LE(off + 8))
          const fsz = Number(ph.readBigUInt64LE(off + 32))
          if (!fsz || fsz > 4096) return null
          const interp = Buffer.alloc(fsz)
          readSync(fd, interp, 0, fsz, foff)
          return interp.toString('utf8').replace(/\0+$/, '')
        }
      }
    } finally {
      closeSync(fd)
    }
  } catch {}
  return null
}

function resolveElfCommand(binaryPath, extraLibDirs = []) {
  const wanted = elfInterp(binaryPath)
  if (!wanted || existsSync(wanted)) {
    return { command: binaryPath, prefixArgs: [], libraryDirs: extraLibDirs }
  }
  const loader = elfInterp(process.execPath)
  if (!loader || !existsSync(loader)) {
    return { command: binaryPath, prefixArgs: [], libraryDirs: extraLibDirs }
  }
  const nixDirs = [dirname(loader), '/run/current-system/sw/share/nix-ld/lib'].filter((dir) => existsSync(dir))
  const libraryDirs = [...extraLibDirs, ...nixDirs]
  return { command: loader, prefixArgs: ['--library-path', libraryDirs.join(':'), binaryPath], libraryDirs }
}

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

  async function prepareTool(name) {
    const target = join(release, 'bin', name)
    const resolved = resolveElfCommand(target, [join(release, 'lib')])
    if (!resolved.prefixArgs.length) return target
    const wrapper = join(release, 'bin', name + '-nix-wrapper.sh')
    const libPath = [...resolved.libraryDirs, process.env.LD_LIBRARY_PATH].filter(Boolean).join(':')
    const quote = (value) => "'" + String(value).replace(/'/g, "'\\''") + "'"
    await writeFile(wrapper, `#!/bin/sh\nexec ${quote(resolved.command)} --library-path ${quote(libPath)} ${quote(target)} "$@"\n`, { mode: 0o700 })
    await chmod(wrapper, 0o700)
    return wrapper
  }
  const nodeLaunch = resolveElfCommand(join(release, 'bin', 'node'), [join(release, 'lib')])
  const [ffmpegPath, ffprobePath] = await Promise.all([prepareTool('ffmpeg'), prepareTool('ffprobe')])
  const ldLibraryPath = [...nodeLaunch.libraryDirs, process.env.LD_LIBRARY_PATH].filter(Boolean).join(':')
  const nodeArgs = nodeLaunch.prefixArgs.length
    ? ['--library-path', ldLibraryPath, join(release, 'bin', 'node'), join(release, 'app', 'dist-server', 'index.js')]
    : [join(release, 'app', 'dist-server', 'index.js')]

  const server = run(nodeLaunch.command, nodeArgs, {
    cwd: join(release, 'app'),
    env: {
      ...process.env,
      NODE_ENV: 'production',
      LD_LIBRARY_PATH: ldLibraryPath,
      SOURCE: 'dopame',
      SKIP_BINARIES_CHECK: '1',
      CONFIG_PATH: config,
      METADATA_PATH: metadata,
      DOPAME_LIBRARY_ROOT: libraries,
      FFMPEG_PATH: ffmpegPath,
      FFPROBE_PATH: ffprobePath,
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
