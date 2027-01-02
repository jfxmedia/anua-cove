import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
const root = fileURLToPath(new URL('../dist/', import.meta.url))
const types = {
  '.webmanifest': 'application/manifest+json',
  '.txt': 'text/plain;charset=utf-8',
  '.html': 'text/html;charset=utf-8',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.css': 'text/css',
  '.ogg': 'audio/ogg',
  '.ktx2': 'image/ktx2',
  '.wasm': 'application/wasm',
  '.webp': 'image/webp',
  '.glb': 'model/gltf-binary',
  '.png': 'image/png',
  '.bin': 'application/octet-stream',
  '.svg': 'image/svg+xml',
}
const host = process.env.HOST || '127.0.0.1',
  port = Number(process.env.PORT) || 3000
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://127.0.0.1')
    if (['/inlet', '/water', '/gpu', '/pc'].includes(url.pathname)) {
      res.writeHead(308, { Location: url.pathname + '/' + url.search }).end()
      return
    }
    const rel = decodeURIComponent(
      url.pathname.endsWith('/') ? url.pathname + 'index.html' : url.pathname,
    )
    const path = resolve(root, '.' + rel)
    if (!path.startsWith(root) || !types[extname(path)] || !['GET', 'HEAD'].includes(req.method))
      throw Error()
    const data = await readFile(path)
    res.writeHead(200, {
      'Content-Type': types[extname(path)],
      'Content-Length': data.length,
      'Cache-Control': 'private, no-cache',
      'X-Content-Type-Options': 'nosniff',
      'X-Robots-Tag': 'noindex, nofollow',
    })
    res.end(req.method === 'HEAD' ? undefined : data)
  } catch {
    res.writeHead(404).end('Missing file')
  }
})
server.listen(port, host, () => console.log('Anua Cove listening on ' + host + ' port ' + port))
