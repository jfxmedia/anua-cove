// Build the island in an isolated process. The catalogue supplies its
// own document, texture loaders and animation clock for shader discovery.
import { mkdir, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { compile } from './gpu-shaders.mjs'
import { textureRequirements } from '../gpu/texture-limits.js'
import { catalogue } from './gpu-catalog.mjs'
import { isSeaProfileVariant } from '../src/sea-profile.js'

const sources = await catalogue()
const programs = {},
  ids = new Map()
function moduleId(code) {
  if (!ids.has(code)) ids.set(code, ids.size)
  return ids.get(code)
}
function compileProgram(source) {
  const p = compile(source)
  if (source.defines.SEPARATE_SEA) p.separateSea = true
  p.vertex = moduleId(p.vertex)
  p.fragment = moduleId(p.fragment)
  return p
}
const profiles = []
for (const [id, source] of Object.entries(sources)) {
  if (isSeaProfileVariant(source.defines)) profiles.push([id, source])
  else programs[id] = compileProgram(source)
}
// Include the peak in the JS bundle so device creation doesn't need to
// wait for the shader library or serialize it with scene asset downloads.
const required = textureRequirements(Object.values(programs))
const library = JSON.stringify({ programs, modules: [...ids.keys()], required })
const baseHash = createHash('sha256').update(library).digest('hex').slice(0, 16)
const baseModules = ids.size
const diagnosticPrograms = Object.fromEntries(profiles.map(([id, source]) => [id, compileProgram(source)]))
const diagnosticRequired = textureRequirements(Object.values(diagnosticPrograms))
for (const [key, maximum] of Object.entries(diagnosticRequired))
  if (maximum > required[key]) throw Error('Sea diagnostic exceeds ordinary shader limits: ' + key)
const diagnostics = JSON.stringify({ baseHash, baseModules, programs: diagnosticPrograms, modules: [...ids.keys()].slice(baseModules) })
await mkdir('.build', { recursive: true })
await writeFile('.build/island.json', library)
await writeFile('.build/sea-diagnostics.json', diagnostics)
console.log('WebGPU island:', Object.keys(programs).length, 'materials,', baseModules, 'WGSL modules')
console.log('Opt-in sea diagnostics:', profiles.length, 'materials,', ids.size - baseModules, 'additional WGSL modules')
console.log('WebGPU peak per stage', required)
