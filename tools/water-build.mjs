// Use the same game entry and assets. The water-only hooks compile away
// in the normal Vite build and are enabled only in this second bundle.
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { build } from 'esbuild'

const { outputFiles } = await build({
  entryPoints: ['src/main.js'],
  define: { 'import.meta.env.MODE': '"water"', 'import.meta.env.ANUA_GPU': 'false' },
  bundle: true,
  minify: true,
  write: false,
  format: 'esm',
  target: 'es2022',
  legalComments: 'inline',
})
const code = outputFiles[0].contents
const id = createHash('sha256').update(code).digest('hex').slice(0, 16)
const entry = 'app-' + id + '.js'
const style = await readFile('water/style.css', 'utf8')
const page = (await readFile('dist/index.html', 'utf8'))
  .replace('<head>', '<head>\n    <base href="/">')
  .replace('<title>Anua Cove</title>', '<title>Anua Cove · Water study</title>')
  .replace(/<link rel="manifest"[^>]+>/, '')
  .replace(/src="\/assets\/index-[^"]+\.js"/, 'src="/water/' + entry + '"')
  .replace('</head>', () => '<style>' + style + '</style>\n</head>')
await mkdir('dist/water', { recursive: true })
await writeFile('dist/water/' + entry, code)
await writeFile('dist/water/index.html', page)
