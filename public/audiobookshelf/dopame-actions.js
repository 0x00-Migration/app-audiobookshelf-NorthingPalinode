import { actions } from 'acde:actions'

const pause = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds))
const itemPath = (id) => '/api/items/' + encodeURIComponent(id)
const libraryPath = (id) => '/api/libraries/' + encodeURIComponent(id)
const idPattern = /^[a-z0-9_-]{1,96}$/i

class ActionError extends Error {
  constructor(code, message) {
    super(message)
    this.code = code
  }
}

function requireId(id, name) {
  if (typeof id !== 'string' || !idPattern.test(id)) throw new ActionError('bad_args', 'Choose a valid ' + name + ' ID.')
  return id
}

function requireName(value, name, maximum = 160) {
  if (typeof value !== 'string' || !value.trim() || value.length > maximum) throw new ActionError('bad_args', 'Enter a valid ' + name + '.')
  return value.trim()
}

function summary(book) {
  return {
    itemId: book.id,
    libraryId: book.libraryId,
    title: book.media.metadata.title || 'Untitled',
    duration: book.media.duration || 0
  }
}

async function client(signal) {
  const until = Date.now() + 6000
  while (Date.now() < until) {
    signal?.throwIfAborted()
    const app = window.$nuxt
    if (app?.$axios && app.$store?.getters['user/getToken']) return app
    if (app?.$route?.path === '/login') break
    await pause(100)
  }
  throw new ActionError('sign_in_required', 'Complete administrator setup and sign in to Audiobookshelf first.')
}

function register(name, handler) {
  actions.handle(name, async (input, call) => {
    try {
      const app = await client(call.signal)
      const api = (method, url, data) => app.$axios.$request({ method, url, data, signal: call.signal })
      return { ok: true, output: await handler(input || {}, api, app, call) }
    } catch (error) {
      if (call.signal?.aborted) return { error: { code: 'cancelled', message: 'The operation was cancelled.' } }
      if (error instanceof ActionError) return { error: { code: error.code, message: error.message } }
      const status = error.response?.status
      const detail = error.response?.data?.error
      return { error: {
        code: status ? 'http_' + status : 'failed',
        message: typeof detail === 'string' ? detail : status === 403
          ? 'The signed-in account does not have permission.'
          : status === 404 ? 'The requested book or library could not be found.' : 'Audiobookshelf could not complete the operation.'
      } }
    }
  })
}

register('list_audiobook_libraries', async (_args, api) => {
  const { libraries } = await api('GET', '/api/libraries')
  return { libraries: libraries.filter((library) => library.mediaType === 'book').map(({ id, name }) => ({ libraryId: id, name })) }
})

register('create_audiobook_library', async ({ name }, api) => {
  const library = await api('POST', '/api/libraries', {
    name: requireName(name, 'library name'), mediaType: 'book', folders: [],
    settings: { metadataPrecedence: ['audioMetatags', 'folderStructure', 'nfoFile', 'txtFiles', 'opfFile', 'absMetadata'] }
  })
  return { libraryId: library.id, name: library.name }
})

register('scan_audiobook_library', async ({ libraryId }, api, _app, call) => {
  const id = requireId(libraryId, 'library')
  call.progress?.(0, 'Scanning the local audiobook library')
  const result = await api('POST', '/api/dopame/libraries/' + encodeURIComponent(id) + '/scan')
  call.progress?.(1, 'Library scan completed')
  return result
})

register('list_audiobooks', async ({ libraryId, page = 0 }, api) => {
  if (!Number.isInteger(page) || page < 0 || page > 2000) throw new ActionError('bad_args', 'Choose a valid page number.')
  const result = await api('GET', libraryPath(requireId(libraryId, 'library')) + '/items?limit=30&page=' + page)
  return {
    books: result.results.map((book) => ({ ...summary(book), authorDisplay: book.media.metadata.authorName || '' })),
    total: result.total,
    page
  }
})

async function savedProgress(api, id) {
  try {
    return await api('GET', '/api/me/progress/' + encodeURIComponent(id))
  } catch (error) {
    if (error.response?.status === 404) return null
    throw error
  }
}

register('read_audiobook', async ({ itemId }, api) => {
  const id = requireId(itemId, 'book')
  const book = await api('GET', itemPath(id) + '?expanded=1')
  if (book.mediaType !== 'book') throw new ActionError('bad_args', 'Choose an audiobook.')
  const savedTime = (await savedProgress(api, id))?.currentTime ?? 0
  const currentTime = window.dopamePlaybackPosition?.(id) ?? savedTime
  const chapters = book.media.chapters || []
  return {
    ...summary(book), authors: (book.media.metadata.authors || []).map((author) => author.name),
    coverAvailable: !!book.media.coverPath,
    chapters: chapters.slice(0, 100).map(({ title, start, end }) => ({ title, start, end })),
    chapterCount: chapters.length, currentTime, savedTime
  }
})

register('play_audiobook', async ({ itemId, fromSeconds }, api, app, call) => {
  const id = requireId(itemId, 'book')
  const book = await api('GET', itemPath(id) + '?expanded=1')
  if (book.mediaType !== 'book' || !(book.media.duration > 0)) throw new ActionError('bad_args', 'Choose an audiobook with audio tracks.')
  if (fromSeconds !== undefined && (!Number.isFinite(fromSeconds) || fromSeconds < 0 || fromSeconds >= book.media.duration)) {
    throw new ActionError('bad_args', 'The start position must be within the book.')
  }
  const details = summary(book)
  const prev = fromSeconds === undefined ? await savedProgress(api, id) : null
  const savedTime = prev?.currentTime || 0
  const startTime = fromSeconds ?? (prev?.isFinished || savedTime >= details.duration ? 0 : savedTime)
  let readPosition
  app.$eventBus.$emit('play-item', {
    libraryItemId: id,
    episodeId: null,
    startTime,
    playAfterSeek: true,
    onPlayer: (reader) => { readPosition = reader },
    queueItems: [{ libraryId: details.libraryId, libraryItemId: id, episodeId: null, title: details.title, subtitle: (book.media.metadata.authors || []).map((author) => author.name).join(', '), duration: details.duration, coverPath: book.media.coverPath }]
  })
  const until = Date.now() + 10000
  while (Date.now() < until) {
    call.signal?.throwIfAborted()
    const audio = document.getElementById('audio-player')
    if (app.$store.state.streamLibraryItem?.id === id && audio && !audio.paused && !audio.seeking && audio.readyState >= 2) {
      const position = readPosition?.()
      if (Number.isFinite(position) && position >= startTime - 0.5 && position <= startTime + 2) {
        return { itemId: id, title: details.title, startedAt: position }
      }
    }
    if (audio?.error) break
    await pause(100)
  }
  throw new ActionError('playback_failed', 'The audio did not start. Check the file in the book’s player.')
})

register('pause_audiobook', async ({ itemId }, api, app) => {
  const id = requireId(itemId, 'book')
  if (app.$store.state.streamLibraryItem?.id !== id || app.$store.state.streamLibraryItem.mediaType !== 'book' ||
      !await window.dopamePausePlayback?.(id)) {
    throw new ActionError('not_playing', 'Open this audiobook in the player first.')
  }
  const currentTime = (await savedProgress(api, id))?.currentTime
  if (!Number.isFinite(currentTime)) throw new ActionError('save_failed', 'Could not read back saved playback progress.')
  return { itemId: id, currentTime }
})

register('update_audiobook_metadata', async ({ itemId, title, authors }, api) => {
  const id = requireId(itemId, 'book')
  const nextTitle = requireName(title, 'book title', 300)
  let authorNames = null
  if (authors !== undefined) {
    if (!Array.isArray(authors) || !authors.length || authors.length > 20) throw new ActionError('bad_args', 'Choose at least one author.')
    authorNames = authors.map((name) => requireName(name, 'author name'))
  }
  const book = await api('GET', itemPath(id))
  if (book.mediaType !== 'book') throw new ActionError('bad_args', 'Choose an audiobook.')
  const metadata = { title: nextTitle }
  if (authorNames) {
    metadata.authors = authorNames.map((name) => ({ name }))
  } else if (Array.isArray(book.media?.metadata?.authors)) {
    metadata.authors = book.media.metadata.authors.map((author) => ({ name: author.name }))
  }
  const result = await api('PATCH', itemPath(id) + '/media', { metadata })
  return { itemId: id, title: result.libraryItem.media.metadata.title, authors: (result.libraryItem.media.metadata.authors || []).map((author) => author.name) }
})

register('create_audiobook_collection', async ({ libraryId, name, bookIds }, api) => {
  const id = requireId(libraryId, 'library')
  if (!Array.isArray(bookIds) || !bookIds.length || bookIds.length > 30) throw new ActionError('bad_args', 'Choose between 1 and 30 books.')
  const ids = [...new Set(bookIds.map((book) => requireId(book, 'book')))]
  const collection = await api('POST', '/api/collections', { libraryId: id, name: requireName(name, 'collection name'), books: ids })
  return { collectionId: collection.id, name: collection.name, bookIds: collection.books.map((book) => book.id) }
})

register('list_audiobook_collections', async ({ libraryId, page = 0 }, api) => {
  const id = requireId(libraryId, 'library')
  if (!Number.isInteger(page) || page < 0 || page > 2000) throw new ActionError('bad_args', 'Choose a valid page number.')
  const result = await api('GET', libraryPath(id) + '/collections?limit=30&page=' + page)
  return {
    collections: result.results.map((collection) => ({
      collectionId: collection.id,
      name: collection.name,
      bookIds: collection.books.map((book) => book.id)
    })),
    total: result.total,
    page
  }
})
