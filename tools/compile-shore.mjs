// Generated code is inline so the standalone build also works with file URLs.
import { execFileSync } from 'node:child_process'
import { readFile, writeFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const dir = await mkdtemp(join(tmpdir(), 'anua-'))
try {
  const file = join(dir, 'surf.wasm')
  execFileSync(
    process.env.ZIG || 'zig',
    [
      'c++',
      '-target',
      'wasm32-freestanding',
      '-O3',
      '-mnontrapping-fptoint',
      '-mbulk-memory',
      '-msimd128',
      '-Wl,--export=waves',
      '-Wl,--export=prepareWaveStatic',
      '-Wl,--export=wavesCached',
      '-nostdlib',
      '-ffp-contract=off',
      '-fno-exceptions',
      '-fno-rtti',
      '-Wl,--no-entry',
      '-Wl,--export=swash',
      '-Wl,--export=integrate',
      '-Wl,--export=transport',
      '-Wl,--export=shapePaths',
      '-Wl,--export=packPaths',
      '-Wl,--export=foamPairs',
      '-Wl,--export=foamPairsScalar',
      '-Wl,--export=springSurface',
      '-Wl,--export=packSurface',
      '-Wl,--export=__heap_base',
      '-Wl,--strip-all',
      'native/shore.cpp',
      '-o',
      file,
    ],
    { stdio: 'inherit' },
  )
  const bytes = await readFile(file)
  const wasm = new WebAssembly.Module(bytes)
  if (WebAssembly.Module.imports(wasm).length) throw Error('Unexpected runtime dependency')
  console.log(bytes.length, WebAssembly.Module.exports(wasm))
  await writeFile(
    'src/shore-binary.js',
    "// Generated from native/shore.cpp by tools/compile-shore.mjs\nexport const binary='" +
      bytes.toString('base64') +
      "'\n",
  )
} finally {
  await rm(dir, { recursive: true, force: true })
}
