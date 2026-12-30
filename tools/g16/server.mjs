// Private Codex preview only. Control comes from local stdin. The browser
// can request staged game assets and submit a single pair of measurements.
import { createHash, randomBytes } from 'node:crypto'
import { readFileSync, readdirSync, lstatSync } from 'node:fs'
import { createServer } from 'node:http'
import { createInterface } from 'node:readline'
import { basename, dirname, extname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { pair } from './measure.js'

const mime = {
  '.html': 'text/html;charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.glb': 'model/gltf-binary',
  '.ogg': 'audio/ogg',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
}
const prefix = '/g16/'
const files = new Map(
  ['index.html', 'client.js', 'load.js', 'style.css', 'measure.js', '../../src/walk-report.js'].map(
    (file) => [
      new URL(file, 'https://local/g16/tools/g16/').pathname,
      readFileSync(new URL(file, import.meta.url)),
    ],
  ),
)
const ui = prefix + 'tools/g16/'
function file(root, key) {
  const filename = join(root, key)
  if (!lstatSync(filename).isFile()) throw Error('Expected a regular file in the game build.')
  return readFileSync(filename)
}

// Pin the bytes before offering a job. A rebuild in a second checkout
// cannot silently change the second walk or its textures mid-comparison.
export function snapshot(build) {
  const study = basename(resolve(build)) === 'water'
  const root = study ? dirname(resolve(build)) : build
  if (study && !lstatSync(join(root, 'water')).isDirectory())
    throw Error('Expected a built water study.')
  if (!lstatSync(join(root, 'assets')).isDirectory()) throw Error('Missing game assets.')
  const entries = new Map(),
    digest = createHash('sha256')
  function add(key) {
    const body = file(root, key)
    digest.update(key + '\0').update(createHash('sha256').update(body).digest())
    entries.set(key, body)
  }
  const pageKey = study ? 'water/index.html' : 'index.html'
  add(pageKey)
  add('mark.svg')
  for (const key of readdirSync(join(root, 'assets')).sort()) {
    if (/^(?:index-[\w-]+\.(js|css)|[\w.-]+\.(png|webp|glb|ogg))$/.test(key)) add('assets/' + key)
  }
  const page = entries.get(pageKey).toString()
  entries.delete(pageKey)
  const match = page.match(
    /<script type="module" crossorigin src="\/(assets\/index-[\w-]+\.js|water\/app-[a-f0-9]{16}\.js)"><\/script>/,
  )
  if (study && match?.[1].startsWith('water/')) add(match[1])
  const css = page.match(/href="\/(assets\/index-[\w-]+\.css)"/)
  if (
    !match ||
    !css ||
    study !== match[1].startsWith('water/') ||
    !entries.has(match[1]) ||
    !entries.has(css[1]) ||
    !page.includes('id="scene"') ||
    !page.includes('id="benchmark"')
  )
    throw Error('Expected the built Anua Cove game.')
  entries.set(
    'index.html',
    Buffer.from(
      page
        .replace(
          match[0],
          '<script type="module" id="arc-entry" src="' +
            ui +
            'load.js" data-game="./' +
            match[1] +
            '"></script>',
        )
        .replace(css[0], 'href="./' + css[1] + '"')
        .replace('<base href="/">', '')
        .replace(/<link rel="manifest"[^>]+>/, ''),
    ),
  )
  return { hash: digest.digest('hex'), entries }
}

const limit = 27000
async function getResult(req) {
  if (
    req.headers['content-type'] !== 'application/json' ||
    req.headers['sec-fetch-site'] !== 'same-origin' ||
    Number(req.headers['content-length']) > limit
  )
    throw Error('Expected a same-origin report.')
  const chunks = []
  let size = 0
  for await (const c of req) {
    size += c.length
    if (size > limit) throw Error('Too large')
    chunks.push(c)
  }
  return pair(JSON.parse(Buffer.concat(chunks).toString()))
}

export function station(receive) {
  let job
  function queue(first, second = first) {
    const a = snapshot(first),
      b = resolve(first) === resolve(second) ? a : snapshot(second)
    const key = randomBytes(16).toString('hex')
    job = { key, builds: [a.hash, b.hash], assets: [a.entries, b.entries], done: false }
    return job.builds
  }
  async function handle(req, res) {
    res.setHeader('Cache-Control', 'private, no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('X-Robots-Tag', 'noindex, nofollow')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; connect-src 'self' blob: data:; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'",
    )
    const send = (status, data = '', type = 'text/plain') =>
      res.writeHead(status, { 'Content-Type': type }).end(data)
    try {
      const { pathname: path } = new URL(req.url, 'http://localhost')
      if (!job) return send(503)
      const here = prefix + job.key + '/'
      if (req.method === 'POST' && path === here + 'report') {
        const current = job
        if (current.done) return send(409)
        const result = await getResult(req)
        if (current !== job || current.done) return send(409)
        receive({ builds: current.builds, ...result })
        current.done = true
        return send(204)
      }
      if (!['GET', 'HEAD'].includes(req.method)) return send(405)
      if (path === '/g16') return res.writeHead(308, { Location: prefix }).end()
      if (path === prefix + 'mark.svg') return send(200, job.assets[0].get('mark.svg'), mime['.svg'])
      if (path === prefix + 'job') {
        const { key, builds, done } = job
        return send(200, JSON.stringify({ key, builds, done }), mime['.json'])
      }
      const name = path === prefix ? ui + 'index.html' : path
      if (files.has(name)) return send(200, files.get(name), mime[extname(name)])
      if (path.startsWith(here)) {
        const [, slot, key] = path.slice(here.length).match(/^([01])\/(.*)$/) ?? []
        const data = job.assets[slot]?.get(key || 'index.html')
        if (data) return send(200, data, mime[extname(key || 'index.html')])
      }
      return send(404)
    } catch {
      return send(400)
    }
  }
  return { queue, handle }
}

export function start({
  fallback,
  host = '127.0.0.1',
  port = 3916,
  base = 'dist',
  candidate = base,
} = {}) {
  let last, expiry
  const app = station((result) => {
    last = result
    clearTimeout(expiry)
    expiry = setTimeout(() => {
      last = undefined
    }, 3600000)
    expiry.unref()
    console.log('Pair complete. Type results here to inspect it for one hour.')
  })
  const queue = (a = base, b = candidate) => console.log('Queued game hashes', app.queue(a, b))
  queue()
  const server = createServer((req, res) => {
    if (fallback && !/^\/g16(?:\/|\?|$)/.test(req.url)) return fallback(req, res)
    return app.handle(req, res)
  })
  server.listen(port, host, () =>
    console.log(
      'Private Anua tests on port ' + port + prefix + ' · next / same / reverse / results / stop',
    ),
  )
  const input = createInterface({ input: process.stdin })
  input.on('line', (line) => {
    try {
      switch (line.trim()) {
        case 'next':
          queue()
          break
        case 'same':
          queue(base, base)
          break
        case 'reverse':
          queue(candidate, base)
          break
        case 'results':
          console.log(last ? JSON.stringify(last) : 'No unexpired results.')
          break
        case 'stop':
          input.close()
          server.close()
          break
      }
    } catch (error) {
      console.error(error.message)
    }
  })
  return server
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  start({
    host: process.env.HOST,
    port: Number(process.env.PORT) || 3916,
    base: process.argv[2],
    candidate: process.argv[3],
  })
}
