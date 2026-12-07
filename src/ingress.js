import { createServer, request } from 'node:http'
import { connect } from 'node:net'
import { chmod } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'

export async function listen({ socket, upstreamSocket, startupDocument, status }) {
  const entryPaths = new Set(['/', '/audiobookshelf', '/audiobookshelf/', '/audiobookshelf/login'])
  const sockets = new Set()
  const server = createServer(async (incoming, response) => {
    const url = new URL(incoming.url, 'http://acde.local')
    if (url.pathname === '/__dopame/startup') {
      response.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
      return response.end(JSON.stringify(status()))
    }
    const handoff = incoming.method === 'GET' && url.searchParams.has('dopame-ready')
    if (incoming.method === 'GET' && (handoff || entryPaths.has(url.pathname))) {
      // On a warm start, serve the app on the first navigation. The desktop can
      // restart the backend when a startup document navigates to the app.
      const deadline = Date.now() + (handoff ? 90000 : 8000)
      while (status().phase === 'starting' && !response.destroyed && Date.now() < deadline) await delay(100)
      if (response.destroyed) return
    }
    if (status().phase !== 'ready') {
      const document = incoming.method === 'GET' && !url.pathname.startsWith('/api/') && !url.pathname.startsWith('/audiobookshelf/api/')
      response.writeHead(document ? 200 : 503, {
        'Content-Type': document ? 'text/html; charset=utf-8' : 'application/json',
        'Cache-Control': 'no-store'
      })
      return response.end(document ? startupDocument : JSON.stringify(status()))
    }

    const upstream = request({ socketPath: upstreamSocket, method: incoming.method, path: incoming.url, headers: incoming.headers }, (result) => {
      response.writeHead(result.statusCode, result.headers)
      result.on('error', () => response.destroy())
      result.pipe(response)
    })
    upstream.on('error', () => {
      if (response.headersSent) response.destroy()
      else response.writeHead(502).end('Audiobookshelf is unavailable.')
    })
    response.on('close', () => upstream.destroy())
    incoming.pipe(upstream)
  })
  server.on('connection', (connection) => {
    sockets.add(connection)
    connection.on('close', () => sockets.delete(connection))
  })
  server.on('upgrade', (incoming, client, head) => {
    const destination = connect(upstreamSocket)
    destination.on('error', () => client.destroy())
    client.on('error', () => destination.destroy())
    client.once('close', () => destination.destroy())
    destination.once('close', () => client.destroy())
    destination.once('connect', () => {
      const headers = []
      for (let index = 0; index < incoming.rawHeaders.length; index += 2) {
        headers.push(incoming.rawHeaders[index] + ': ' + incoming.rawHeaders[index + 1])
      }
      destination.write([incoming.method + ' ' + incoming.url + ' HTTP/' + incoming.httpVersion, ...headers, '', ''].join('\r\n'))
      if (head.length) destination.write(head)
      client.pipe(destination).pipe(client)
    })
  })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(socket, resolve)
  })
  await chmod(socket, 0o600)
  return () => {
    server.close()
    for (const connection of sockets) connection.destroy()
  }
}
