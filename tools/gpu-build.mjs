import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { build } from 'esbuild'
import { compile } from './gpu-shaders.mjs'
import { textureRequirements } from '../gpu/texture-limits.js'

const define = { 'import.meta.env.MODE': '"water"', 'import.meta.env.ANUA_GPU': 'true' }
const dir = 'dist/gpu/'
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex').slice(0, 16)
await mkdir(dir, { recursive: true })
await build({
  entryPoints: ['tools/gpu-catalog.mjs'],
  outfile: '.build/catalog.mjs',
  platform: 'node',
  packages: 'external',
  format: 'esm',
  bundle: true,
  define,
})
const { catalogue } = await import('../.build/catalog.mjs')
const sources = await catalogue()
const programs = {},
  ids = new Map()
function moduleId(code) {
  if (!ids.has(code)) ids.set(code, ids.size)
  return ids.get(code)
}
for (const [id, source] of Object.entries(sources)) {
  const p = compile(source)
  if (source.defines.SEPARATE_SEA) p.separateSea = true
  p.vertex = moduleId(p.vertex)
  p.fragment = moduleId(p.fragment)
  programs[id] = p
}
// Include the peak in the JS bundle so device creation doesn't need to
// wait for the shader library or serialize it with scene asset downloads.
const required = textureRequirements(Object.values(programs))
const library = JSON.stringify({ programs, modules: [...ids.keys()], required })
const shaders = 'island-' + digest(library) + '.json'
const { outputFiles } = await build({
  entryPoints: ['src/main.js'],
  define: {
    ...define,
    ANUA_SHADERS: JSON.stringify('/gpu/' + shaders),
    ANUA_SEA_LIMITS: JSON.stringify(required),
  },
  bundle: true,
  minify: true,
  write: false,
  format: 'esm',
  target: 'es2022',
  legalComments: 'inline',
})
const code = outputFiles[0].contents
const entry = 'app-' + digest(code) + '.js'
const page = (await readFile('dist/water/index.html', 'utf8'))
  .replace('Anua Cove · Water study', 'Anua Cove · WebGPU')
  .replace(/src="\/water\/app-[^"]+\.js"/, 'src="/gpu/' + entry + '"')
await writeFile(dir + shaders, library)
await writeFile(dir + entry, code)
await writeFile(dir + 'index.html', page)
// The PC window always ships the same program, assets and shader library.
const pc = page
  .replace('<html lang="en">', '<html lang="en" data-pc>')
  .replace('Anua Cove · WebGPU', 'Anua Cove · PC')
await mkdir('dist/pc', { recursive: true })
await writeFile('dist/pc/index.html', pc)
console.log('WebGPU island:', Object.keys(programs).length, 'materials,', ids.size, 'WGSL modules')
console.log('WebGPU peak per stage', required)
