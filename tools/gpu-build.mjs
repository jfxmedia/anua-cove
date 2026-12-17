// Build the island in an isolated process. The catalogue supplies its
// own document, texture loaders and animation clock for shader discovery.
import { mkdir, writeFile } from 'node:fs/promises'
import { compile } from './gpu-shaders.mjs'
import { textureRequirements } from '../gpu/texture-limits.js'
import { catalogue } from './gpu-catalog.mjs'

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
await mkdir('.build', { recursive: true })
await writeFile('.build/island.json', library)
console.log('WebGPU island:', Object.keys(programs).length, 'materials,', ids.size, 'WGSL modules')
console.log('WebGPU peak per stage', required)
