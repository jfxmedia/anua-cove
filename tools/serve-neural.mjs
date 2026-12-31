// Loopback experiment only. Vite's normal development and release configs
// never import this plugin or include an offline checkpoint.
import { readFile, realpath } from 'node:fs/promises'
import { isAbsolute, relative, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { normalizePath } from 'vite'
import { reconstructionSource } from '../gpu/reconstruction.js'
import { withNeuralWeight } from './history-shader.mjs'
import { neuralShader } from './neural-history.mjs'

export function checkLocation(root, path) {
  const name = relative(root, path)
  if (!isAbsolute(name) && !name.startsWith('..' + sep) && !name.startsWith('captures' + sep))
    throw Error('Keep the private checkpoint under captures/ or outside the project')
}

export function neuralTrial(model) {
  const network = neuralShader(model)
  const programs = [false, true].map(tiled => withNeuralWeight(reconstructionSource(tiled), network))
  const file = normalizePath(fileURLToPath(new URL('../gpu/reconstruction.js', import.meta.url)))
  return {
    name: 'local-neural-history',
    apply: 'serve',
    enforce: 'pre',
    // Prebundling moves import.meta.url into the cache. Keep the KTX2
    // loader next to its relative Basis JS and Wasm worker dependencies.
    config() {
      return { optimizeDeps: { exclude: ['three/addons/loaders/KTX2Loader.js'] } }
    },
    transformIndexHtml(html, context) {
      const url = new URL(context.originalUrl ?? context.path, 'http://127.0.0.1')
      if (url.searchParams.get('neural') !== '1') return html
      const option = '<option value="advanced">Advanced</option>'
      if (!html.includes(option)) throw Error('Missing Advanced control')
      return html.replace(option, '<option value="advanced" data-neural>Advanced · Local neural trial</option>')
    },
    transform(code, id) {
      if (id.split('?')[0] !== file) return
      const slot = 'const code = tiled ? reconstructionSource(true) : reconstructionWGSL'
      if (code.split(slot).length !== 2) throw Error('Check the reconstruction shader binding')
      return code.replace(slot, () =>
        'const code = document.querySelector("#reconstructionProfile [data-neural]") ? ' +
        JSON.stringify(programs) + '[Number(tiled)] : tiled ? reconstructionSource(true) : reconstructionWGSL')
    },
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , path] = process.argv
  if (!path) throw Error('Usage: node tools/serve-neural.mjs path/to/private-checkpoint.json')
  const checkpoint = await realpath(path)
  checkLocation(await realpath('.'), checkpoint)
  const plugin = neuralTrial(JSON.parse(await readFile(checkpoint, 'utf8')))
  const { createServer } = await import('vite')
  const server = await createServer({
    plugins: [plugin],
    server: {
      host: '127.0.0.1', port: Number(process.env.PORT) || 5175, strictPort: true,
      cors: false, hmr: false, headers: { 'Cache-Control': 'no-store' },
      fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.private/**', '**/captures/**'] },
    },
  })
  await server.listen()
  server.printUrls()
  console.log('Use ?neural=1 with a temporal preset and Advanced. Omit the query for the control.')
}
