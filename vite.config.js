import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { defineConfig } from 'vite'
import { stampVersion } from './tools/versions.mjs'

const license = readFileSync(new URL('./public/credits.txt', import.meta.url), 'utf8')

// Only the launch settings change. Existing bookmarks keep their query and
// fragment, and every entry uses the same hashed program and shader library.
function entry(html, route) {
  if (route === '/') return html
  const pc = route === '/pc/'
  const title = pc ? 'PC' : route === '/water/' ? 'Water study' : 'WebGPU'
  return html
    .replace('<html lang="en">', '<html lang="en" ' + (pc ? 'data-pc' : 'data-study') + '>')
    .replace('<head>', '<head>\n    <base href="/">')
    .replace('<title>Anua Cove</title>', '<title>Anua Cove · ' + title + '</title>')
    .replace(/<link rel="manifest"[^>]+>/, '')
}

export default defineConfig(async () => {
  execFileSync(process.execPath, ['tools/gpu-build.mjs'], { stdio: 'inherit' })
  const library = readFileSync('.build/island.json')
  const hash = createHash('sha256').update(library).digest('hex').slice(0, 16)
  const shaders = 'gpu/island-' + hash + '.json'
  const diagnostics = readFileSync('.build/sea-diagnostics.json')
  const diagnosticHash = createHash('sha256').update(diagnostics).digest('hex').slice(0, 16)
  const diagnosticShaders = 'gpu/island-diag-' + diagnosticHash + '.json'
  const routes = ['/gpu/', '/pc/', '/water/']
  const rockOrders = process.env.ANUA_ROCK_ORDER === '1'
    ? await (await import('./tools/rock-draw-orders.mjs')).buildRockOrders() : null
  return {
    define: {
      ANUA_ROCK_DRAW_ORDERS: JSON.stringify(rockOrders),
      ANUA_SHADERS: JSON.stringify('/' + shaders),
      ANUA_SHADER_HASH: JSON.stringify(hash),
      ANUA_SEA_DIAGNOSTICS: JSON.stringify('/' + diagnosticShaders),
      ANUA_SEA_LIMITS: JSON.stringify(JSON.parse(library).required),
    },
    build: {
      rollupOptions: {
        output: { entryFileNames: 'gpu/app-[hash:16].js', hashCharacters: 'hex', inlineDynamicImports: true },
      },
    },
    plugins: [
      {
        name: 'cove-island',
        transformIndexHtml(html, ctx) {
          const route = ctx.originalUrl?.split('?')[0]
          const page = stampVersion(html).replace('</head>', '<!--\n' + license + '\n-->\n</head>')
          return routes.includes(route) ? entry(page, route) : page
        },
        configureServer(server) {
          server.middlewares.use('/' + shaders, (_, res) => {
            res.setHeader('Content-Type', 'application/json')
            res.end(library)
          })
          server.middlewares.use('/' + diagnosticShaders, (_, res) => {
            res.setHeader('Content-Type', 'application/json')
            res.end(diagnostics)
          })
        },
        generateBundle() {
          this.emitFile({ type: 'asset', fileName: shaders, source: library })
          this.emitFile({ type: 'asset', fileName: diagnosticShaders, source: diagnostics })
        },
        async writeBundle({ dir }) {
          const page = await readFile(join(dir, 'index.html'), 'utf8')
          for (const route of routes) {
            await mkdir(join(dir, route), { recursive: true })
            await writeFile(join(dir, route, 'index.html'), entry(page, route))
          }
        },
      },
    ],
  }
})
