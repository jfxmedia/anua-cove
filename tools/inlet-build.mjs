// Keep this self-contained experiment out of the shipping build and Worker.
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { build } from 'esbuild'
import { files } from '../inlet/assets.js'
const mime = { webp: 'image/webp', png: 'image/png', glb: 'model/gltf-binary', ogg: 'audio/ogg' }
const assets = {}
for (const name of files) {
  const type = mime[name.split('.').pop()]
  const bytes = await readFile('public/assets/' + name)
  assets[name] = 'data:' + type + ';base64,' + bytes.toString('base64')
}
const js = await build({
  entryPoints: ['inlet/app.js'],
  format: 'esm',
  target: 'es2022',
  bundle: true,
  write: false,
  minify: true,
  legalComments: 'inline',
})
const template = await readFile('inlet/index.html', 'utf8')
const style = await readFile('inlet/style.css', 'utf8')
const credits =
  (await readFile('public/credits.txt', 'utf8')) +
  '\n' +
  (await readFile('node_modules/three/LICENSE', 'utf8'))
const script = 'globalThis.inletFiles=' + JSON.stringify(assets) + ';\n' + js.outputFiles[0].text
const html = template
  .replace(/<link rel="stylesheet" href="\.\/style\.css"\s*\/?>/, () => '<style>' + style + '</style>')
  .replace(
    '<script type="module" src="./app.js"></script>',
    () =>
      '<script type="module">' +
      script.replace(/<\/script/gi, '<\\/script') +
      '</script><pre hidden>' +
      credits.replaceAll('&', '&amp;').replaceAll('<', '&lt;') +
      '</pre>',
  )
if (!html.includes('globalThis.inletFiles=') || !html.includes('<style>'))
  throw Error('Inlet entry tags changed')
const file = 'captures/Anua-Inlet.html'
await mkdir('captures', { recursive: true })
await writeFile(file, html)
console.log(file, Buffer.byteLength(html), 'bytes including', files.length, 'assets')
