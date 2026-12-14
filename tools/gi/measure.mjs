// Evaluate actual packed probes at their centers, excluding skylight, direct
// light and postprocessing. Test all candidates against identical RGB targets.
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { layout } from '../../src/probe-layout.js'
import sharp from 'sharp'
const folder = process.argv[2]
if (!folder) throw Error('Pass a directory containing field.bin and reference.csv')
const { nx, nz, ny, keys, origin, pitch } = layout,
  n = nx * nz * ny,
  stride = keys * 22
const input = await readFile(join(folder, 'field.bin'))
const field = new Float32Array(input.buffer, input.byteOffset, input.byteLength / 4)
assert.equal(field.length, n * stride)
const { data: old, info } = await sharp('tools/gi/study/light.png')
  .removeAlpha()
  .raw()
  .toBuffer({ resolveWithObject: true })
assert.equal(info.channels, 3)
// Same 3-axis tent as the shipped bounce field. Filter luminance-weighted
// directional moments before dividing by the local energy.
for (const [skip, width] of [
  [1, nx],
  [nx, nz],
  [nx * nz, ny],
]) {
  const source = field.slice()
  for (let i = 0; i < n; i++) {
    const x = Math.floor(i / skip) % width
    if (x === 0 || x === width - 1) continue
    for (let j = i * stride; j < (i + 1) * stride; j++) {
      field[j] += 0.239 * (source[j - stride * skip] + source[j + stride * skip] - 2 * source[j])
    }
  }
}
const luminance = (c) => c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722
const byte = (x) => Math.round(255 * Math.max(0, Math.min(1, x)))
const bound = (x) => Math.max(0, x)
const sum = (u, v) => u.map((x, j) => x + v[j])
const mix = (u, v) => u.map((x, j) => 0.5 * (x + v[j]))
const params = new Uint8Array(11 * keys * n)
let different = 0,
  total = 0
function encode(i, k, includeSecond) {
  const c = i * stride + 22 * k
  const at = (j) => field[c + j] + (includeSecond ? field[c + 11 + j] : 0)
  const y = at(0) * 0.2126 + at(1) * 0.7152 + at(2) * 0.0722
  const dst = new Uint8Array(11)
  for (let j = 0; j < 3; j++) dst[j] = byte(Math.sqrt(at(j) * 2.5))
  for (let j = 3; j < 11; j++) dst[j] = byte(0.5 + (0.5 * at(j)) / (y + 0.00025))
  return dst
}
function decode(t) {
  return Array.from(t, (x, i) => (i < 3 ? 0.4 * (x / 255) ** 2 : (2 * x) / 255 - 1))
}
for (let i = 0; i < n; i++) {
  const s = (Math.floor(i / nx) * info.width + (i % nx)) * 3
  for (let k = 0; k < keys; k++) {
    const data = encode(i, k, true)
    params.set(data, (i + k * n) * 11)
    for (let j = 0; j < 3; j++) {
      const before = byte(Math.sqrt(field[i * stride + 22 * k + j] * 2.5))
      if (before !== old[s + nx * 3 * (2 + k) + j]) different++
      total++
    }
  }
}
// A direct comparison with the served first-bounce data catches geometry
// mismatches, exported texture changes, or changes to the sampling strategy.
assert(different / total < 1e-5, 'First bounce does not match the served atlas')
await writeFile(join(folder, 'encoded.bin'), params)
const lines = (await readFile(join(folder, 'reference.csv'), 'utf8')).trim().split('\n').slice(1)
const half = lines.length / 2
assert.equal(half, 24 * 26 * 7)
const samples = []
function fit(coeff, x, y, z) {
  const [r, g, b, u, v, w, xx, yy, xy, yz, zx] = coeff
  const linear = 1 + 2 * (x * u + y * v + z * w)
  const axis = linear + 1.875 * (xx * (x * x - z * z) + yy * (y * y - z * z))
  const quadratic = axis + 3.75 * (xy * x * y + yz * y * z + zx * z * x)
  const rgb = (t) => [r * bound(t), g * bound(t), b * bound(t)]
  return { linear: rgb(linear), axis: rgb(axis), quadratic: rgb(quadratic) }
}
for (let row = 0; row < half; row++) {
  const raw = lines[row].split(','),
    a = raw.map(Number),
    b = lines[row + half].split(',').map(Number)
  assert.equal(raw.slice(1, 10).join(','), lines[row + half].split(',').slice(1, 10).join(','))
  const [_, site, , px, py, pz, k, x, y, z] = a
  const i = (px - origin[0]) / pitch + nx * ((pz - origin[1]) / pitch + (nz * (py - origin[2])) / pitch)
  const s = (Math.floor(i / nx) * info.width + (i % nx)) * 3
  const j = s + nx * 3 * (2 + k),
    c = i * stride + 22 * k
  const base = Array.from(old.slice(j, j + 3), (t) => 0.4 * (t / 255) ** 2)
  const up = old[s + nx * 3 * (2 + keys + Math.floor(k / 3)) + (k % 3)] / 127.5 - 1
  const current = base.map((l) => l * Math.max(0.05, 1 + 1.65 * y * up))
  const first = fit(decode(encode(i, k, false)), x, y, z)
  const coeff = decode(params.subarray(11 * (i + k * n), 11 * (i + k * n + 1)))
  const combined = fit(coeff, x, y, z)
  const directFirst = mix(a.slice(10, 13), b.slice(10, 13))
  const directSecond = mix(a.slice(13, 16), b.slice(13, 16))
  const target = sum(directFirst, directSecond)
  const shIdeal = mix(a.slice(16), b.slice(16)).map(bound)
  const estimateA = sum(a.slice(10, 13), a.slice(13, 16)),
    estimateB = sum(b.slice(10, 13), b.slice(13, 16))
  const y2 = field[c + 4] + field[c + 15]
  const gain =
    1 +
    1.65 *
      y *
      (byte(
        0.5 + (0.5 * y2) / (luminance([0, 1, 2].map((j) => field[c + j] + field[c + j + 11])) + 0.002),
      ) /
        127.5 -
        1)
  const vertical = coeff.slice(0, 3).map((l) => l * Math.max(0.05, gain))
  samples.push({
    site,
    region: raw[2],
    xyz: [px, py, pz],
    k,
    n: [x, y, z],
    directFirst,
    directSecond,
    target,
    results: {
      current,
      vertical,
      firstLinear: first.linear,
      firstQuadratic: first.quadratic,
      ...combined,
      shIdeal,
      estimateA,
      estimateB,
    },
  })
}
function score(rows) {
  const energy = rows.reduce((s, r) => s + luminance(r.target), 0)
  const fraction = rows.reduce((s, r) => s + luminance(r.directSecond), 0) / energy
  const errors = {}
  for (const mode of Object.keys(rows[0].results)) {
    let err = 0,
      power = 0,
      abs = 0,
      brightness = 0
    for (const { target, results } of rows) {
      const prediction = results[mode]
      for (let j = 0; j < 3; j++) {
        err += (target[j] - prediction[j]) ** 2
        power += target[j] ** 2
        abs += Math.abs(target[j] - prediction[j])
        brightness += target[j]
      }
    }
    errors[mode] = { relativeRMS: Math.sqrt(err / power), relativeAbsolute: abs / brightness }
  }
  return { cases: rows.length, secondFraction: fraction, errors }
}
const groups = { all: score(samples) }
for (const region of ['trail', 'palms', 'beach', 'shore'])
  groups[region] = score(samples.filter((r) => r.region === region))
groups.walls = score(samples.filter((r) => r.n[1] === 0))
groups.up = score(samples.filter((r) => r.n[1] === 1))
groups.down = score(samples.filter((r) => r.n[1] === -1))
const results = {
  checkedRGB: total,
  different,
  referenceRaysPerSite: 65536,
  gridRaysPerSite: 192,
  sites: 24,
  hours: [7.5, 9, 10.5, 12, 13.5, 15, 16.5],
  groups,
}
await writeFile('docs/gi/measurement.json', JSON.stringify(results, null, 2) + '\n')
await writeFile(join(folder, 'samples.json'), JSON.stringify(samples))
console.log({ total, different })
console.table(
  Object.entries(groups).map(([name, { cases, secondFraction, errors }]) => ({
    name,
    cases,
    secondPct: +(secondFraction * 100).toFixed(1),
    ...Object.fromEntries(
      Object.entries(errors).map(([k, { relativeRMS }]) => [k, +(relativeRMS * 100).toFixed(1)]),
    ),
  })),
)
