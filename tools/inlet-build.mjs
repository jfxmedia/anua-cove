// The hosted entry reuses the island assets. Only the portable copy embeds them.
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { build } from 'esbuild'
import { files } from '../inlet/assets.js'
import { stampVersion } from './versions.mjs'
const hosted = process.argv.includes('--hosted')
const js = await build({
  entryPoints: ['inlet/app.js'],
  format: 'esm',
  target: 'es2022',
  bundle: true,
  write: false,
  minify: true,
  legalComments: 'inline',
})
const template = stampVersion(await readFile('inlet/index.html', 'utf8'))
const style = await readFile('inlet/style.css', 'utf8')
const credits =
  (await readFile('public/credits.txt', 'utf8')) +
  '\n' +
  (await readFile('node_modules/three/LICENSE', 'utf8'))
const dir = hosted ? 'dist/inlet' : 'captures'
await mkdir(dir, { recursive: true })
const code = js.outputFiles[0].text
let entry
if (hosted) {
  const hash = createHash('sha256').update(code).digest('hex').slice(0, 16)
  const name = 'app-' + hash + '.js'
  await writeFile(dir + '/' + name, code)
  entry = '<script type="module" src="/inlet/' + name + '"></script>'
} else {
  const mime = { webp: 'image/webp', png: 'image/png', glb: 'model/gltf-binary', ogg: 'audio/ogg' }
  const assets = {}
  for (const name of files) {
    const type = mime[name.split('.').pop()]
    const bytes = await readFile('public/assets/' + name)
    assets[name] = 'data:' + type + ';base64,' + bytes.toString('base64')
  }
  const script = 'globalThis.inletFiles=' + JSON.stringify(assets) + ';\n' + code
  entry = '<script type="module">' + script.replace(/<\/script/gi, '<\\/script') + '</script>'
}
const html = template
  .replace(/<link rel="stylesheet" href="\.\/style\.css"\s*\/?>/, () => '<style>' + style + '</style>')
  .replace(
    '<script type="module" src="./app.js"></script>',
    () => entry + '<pre hidden>' + credits.replaceAll('&', '&amp;').replaceAll('<', '&lt;') + '</pre>',
  )
if (!html.includes(entry) || !html.includes('<style>')) throw Error('Inlet entry tags changed')
const file = dir + (hosted ? '/index.html' : '/Anua-Inlet.html')
await writeFile(file, html)
console.log(
  file,
  Buffer.byteLength(html),
  'bytes',
  hosted ? 'sharing' : 'including',
  files.length,
  'assets',
)
