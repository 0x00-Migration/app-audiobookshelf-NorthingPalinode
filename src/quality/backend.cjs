const { execFile } = require('node:child_process')
const { createHash, randomUUID } = require('node:crypto')
const { createReadStream } = require('node:fs')
const fs = require('node:fs/promises')
const path = require('node:path')
const { promisify } = require('node:util')

const Database = require('../Database')
const LibraryScanner = require('../scanner/LibraryScanner')
const LibraryItemController = require('../controllers/LibraryItemController')
const LibraryController = require('../controllers/LibraryController')
const Logger = require('../Logger')

const run = promisify(execFile)
const edits = new Map()

function endpoint(handler) {
  return (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch((error) => {
      if (res.destroyed) return
      if (res.headersSent) return next(error)
      Logger.error('[Dopame] Request failed', error)
      res.status(500).json({ error: 'Operation failed. Please retry.' })
    })
  }
}

function bookMetadata(item) {
  return {
    title: item.media.title || null,
    authors: (item.media.authors || []).map(({ name }) => name)
  }
}

function historyFile(item) {
  const id = createHash('sha256').update(item.id).digest('hex')
  return path.join(global.ConfigPath, 'dopame-metadata-history', id + '.json')
}

async function readHistory(item) {
  try {
    return JSON.parse(await fs.readFile(historyFile(item), 'utf8'))
  } catch (error) {
    if (error.code === 'ENOENT') return []
    throw error
  }
}

async function recordChange(item, metadata) {
  if (!item.isBook || !metadata) return
  const current = bookMetadata(item)
  const title = typeof metadata.title === 'number' ? String(metadata.title) : metadata.title
  const titleChanged = (typeof title === 'string' || title === null) && (title || null) !== current.title
  const authors = Array.isArray(metadata.authors)
    ? metadata.authors.map((entry) => typeof entry?.name === 'string' ? entry.name.trim() : '').filter(Boolean)
    : current.authors
  if (!titleChanged && JSON.stringify(authors) === JSON.stringify(current.authors)) return

  const previous = await readHistory(item)
  if (previous.length && JSON.stringify(previous[0].metadata) === JSON.stringify(current)) return
  const destination = historyFile(item)
  const temporary = destination + '.' + randomUUID() + '.tmp'
  await fs.mkdir(path.dirname(destination), { recursive: true, mode: 0o700 })
  try {
    await fs.writeFile(temporary, JSON.stringify([
      { id: randomUUID(), at: new Date().toISOString(), metadata: current },
      ...previous.slice(0, 19)
    ]), { mode: 0o600 })
    await fs.rename(temporary, destination)
  } finally {
    await fs.rm(temporary, { force: true })
  }
}

async function editMedia(router, req, res, revision = null) {
  const id = req.libraryItem.id
  const previous = edits.get(id) || Promise.resolve()
  const done = previous.catch(() => {}).then(async () => {
    const item = await Database.libraryItemModel.getExpandedById(id)
    if (!item?.media) return res.sendStatus(404)
    if (!req.user.canUpdate || !req.user.checkCanAccessLibraryItem(item)) return res.sendStatus(403)
    req.libraryItem = item
    if (revision) {
      if (!item.isBook) return res.sendStatus(404)
      const entry = (await readHistory(item)).find((record) => record.id === revision)
      if (!entry) return res.status(404).json({ error: 'This version is no longer available.' })
      req.body = { metadata: { title: entry.metadata.title, authors: entry.metadata.authors.map((name) => ({ name })) } }
    }
    await recordChange(item, req.body.metadata)
    await LibraryItemController.updateMedia.call(router, req, res)
  })
  edits.set(id, done)
  try {
    await done
  } finally {
    if (edits.get(id) === done) edits.delete(id)
  }
}

function signalFor(res) {
  const controller = new AbortController()
  res.once('close', () => controller.abort())
  return controller.signal
}

function trackEntries(book) {
  return book.includedAudioFiles.map((file) => ({
    file: file.metadata.path,
    name: path.basename(file.metadata.path || 'Unknown track'),
    index: Number(file.index) || 0
  })).sort((first, second) => first.index - second.index)
}

async function managedTrack(root, track) {
  if (!track.file) throw new Error('File missing')
  const actual = await fs.realpath(track.file)
  const location = path.relative(root, actual)
  if (!location || location.startsWith('..' + path.sep) || location === '..' || path.isAbsolute(location)) {
    throw new Error('File outside the managed library')
  }
  const info = await fs.stat(actual)
  if (!info.isFile()) throw new Error('File not readable')
  return { path: actual, size: info.size }
}

async function integrity(req, res) {
  const item = req.libraryItem
  if (!item.isBook) return res.sendStatus(404)
  const signal = signalFor(res)
  const root = await fs.realpath(process.env.DOPAME_LIBRARY_ROOT)
  const entries = []
  for (const track of trackEntries(item.media)) {
    let status = 'unavailable'
    try {
      const file = await managedTrack(root, track)
      status = 'decode_error'
      await run(process.env.FFMPEG_PATH, [
        '-nostdin', '-hide_banner', '-v', 'error', '-xerror', '-err_detect', 'explode',
        '-protocol_whitelist', 'file,pipe', '-i', file.path, '-map', '0:a:0', '-f', 'null', '-'
      ], { signal, timeout: 150000, maxBuffer: 32 * 1024 })
      status = 'ok'
    } catch (error) {
      if (signal.aborted) return
      if (error.killed) status = 'timed_out'
    }
    entries.push({ name: track.name, status })
  }
  res.json({ tracks: entries })
}

async function checksum(filename, signal) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(filename, { signal })) hash.update(chunk)
  return hash.digest('hex')
}

async function duplicates(req, res) {
  const item = req.libraryItem
  if (!item.isBook) return res.sendStatus(404)
  const signal = signalFor(res)
  const root = await fs.realpath(process.env.DOPAME_LIBRARY_ROOT)
  const tracks = trackEntries(item.media)
  if (!tracks.length) return res.json({ matches: [], skipped: 0 })
  let source
  try {
    source = await Promise.all(tracks.map((track) => managedTrack(root, track)))
  } catch {
    return res.status(409).json({ error: 'One of this book’s tracks is unavailable. Scan the library and retry.' })
  }

  const books = await Database.libraryItemModel.findAll({
    where: { libraryId: item.libraryId, mediaType: 'book' },
    include: [{ model: Database.bookModel, attributes: ['id', 'title', 'audioFiles', 'tags', 'explicit'] }]
  })
  const matches = []
  let hashes
  let skipped = 0
  for (const other of books) {
    signal.throwIfAborted()
    if (other.id === item.id || !other.media) continue
    if (!req.user.checkCanAccessLibraryItem(other)) continue
    const candidate = trackEntries(other.media)
    if (candidate.length !== tracks.length) continue
    try {
      const files = await Promise.all(candidate.map((track) => managedTrack(root, track)))
      if (files.some((file, index) => file.size !== source[index].size)) continue
      if (!hashes) {
        hashes = []
        for (const file of source) hashes.push(await checksum(file.path, signal))
      }
      let equal = true
      for (let index = 0; index < files.length; index++) {
        if (await checksum(files[index].path, signal) !== hashes[index]) {
          equal = false
          break
        }
      }
      if (equal) matches.push({ id: other.id, title: other.media.title || 'Untitled' })
    } catch {
      if (signal.aborted) return
      skipped++
    }
  }
  res.json({ matches, skipped })
}

async function scan(req, res) {
  if (!req.user.isAdminOrUp) return res.sendStatus(403)
  if (LibraryScanner.isLibraryScanning(req.library.id)) return res.status(409).json({ error: 'A scan is already running.' })
  const library = req.library
  const before = Number(library.lastScan) || 0
  // The app's ingress closes this upstream connection when the caller cancels.
  // Only this request's scanner may be cancelled, while it is still running.
  const cancel = () => LibraryScanner.setCancelLibraryScan(library.id)
  if (res.destroyed) return
  res.once('close', cancel)
  try {
    await LibraryScanner.scan(library)
  } finally {
    res.off('close', cancel)
  }
  await Database.resetLibraryIssuesFilterData(library.id)
  if (res.destroyed) return
  const finishedAt = Number(library.lastScan)
  if (!finishedAt || finishedAt <= before) return res.status(409).json({ error: 'The scan did not finish. Check the library activity and retry.' })
  res.json({ libraryId: library.id, finishedAt })
}

function registerDopameRoutes(api) {
  const withItem = LibraryItemController.middleware.bind(LibraryItemController)
  api.router.get('/dopame/items/:id/integrity', withItem, endpoint(integrity))
  api.router.get('/dopame/items/:id/duplicates', withItem, endpoint(duplicates))
  api.router.get('/dopame/items/:id/history', withItem, endpoint(async (req, res) => {
    if (!req.libraryItem.isBook) return res.sendStatus(404)
    if (!req.user.canUpdate) return res.sendStatus(403)
    const current = bookMetadata(req.libraryItem)
    const revisions = (await readHistory(req.libraryItem)).filter((record) => JSON.stringify(record.metadata) !== JSON.stringify(current))
    res.json({ current, revisions })
  }))
  api.router.post('/dopame/items/:id/history/:revision/restore', withItem, endpoint((req, res) => editMedia(api, req, res, req.params.revision)))
  api.router.post('/dopame/libraries/:id/scan', LibraryController.middleware.bind(LibraryController), endpoint(scan))
}

module.exports = { endpoint, editMedia, registerDopameRoutes }
