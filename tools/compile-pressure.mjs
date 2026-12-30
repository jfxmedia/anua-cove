import { execFileSync } from 'node:child_process'
import { readFile, writeFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dir = await mkdtemp(join(tmpdir(), 'anua-pressure-'))
try {
  const file = join(dir, 'pressure.wasm')
  execFileSync(process.env.ZIG || 'zig', [
    'c++', '-target', 'wasm32-freestanding', '-O3', '-mnontrapping-fptoint', '-mbulk-memory',
    '-msimd128', '-nostdlib', '-ffp-contract=off', '-fno-exceptions', '-fno-rtti',
    '-Wl,--no-entry', '-Wl,--strip-all', '-Wl,--export=prepare', '-Wl,--export=solve',
    '-Wl,--export=input', '-Wl,--export=neighbors', '-Wl,--export=result',
    'native/pressure.cpp', '-o', file,
  ], { stdio: 'inherit' })
  const bytes = await readFile(file)
  const wasm = new WebAssembly.Module(bytes)
  if (WebAssembly.Module.imports(wasm).length) throw Error('Unexpected runtime dependency')
  await writeFile(
    'src/pressure-binary.js',
    "// Generated from native/pressure.cpp by tools/compile-pressure.mjs\nexport const binary='" +
      bytes.toString('base64') + "'\n",
  )
  console.log('Spring pressure kernel', bytes.length, 'bytes')
} finally {
  await rm(dir, { recursive: true, force: true })
}
