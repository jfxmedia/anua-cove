// Offline, two isolated software browser runs, one build. Keep unpadded
// reference bytes in memory only. Never record speed from these runs.
import assert from 'node:assert/strict'
import { resolve } from 'node:path'

export function deltaStats(a, b) {
  assert(a.length > 0 && a.length % 4 === 0 && a.length === b.length)
  let changed = 0, max = 0, aboveOne = 0, sum = 0, alpha = 0
  for (let i = 0; i < a.length; i += 4) {
    const x = Math.abs(a[i] - b[i]), y = Math.abs(a[i+1] - b[i+1]), z = Math.abs(a[i+2] - b[i+2])
    const peak = Math.max(x, y, z)
    if (peak) changed++
    if (peak > 1) aboveOne++
    if (a[i+3] !== b[i+3]) alpha++
    max = Math.max(max, peak)
    sum += x + y + z
  }
  return { pixels:a.length/4, changed, aboveOne, max, sum, alpha }
}

if (import.meta.main) {
  const out = resolve(process.argv[2] || 'captures/rock-deltas')
  assert(!process.env.PARITY_BASE, 'Use FRAME_PARITY separately for the strict gate')
  Object.assign(process.env, { FRAME_PARITY:'1', CAPTURE:'0', ROCK_ORDER:'0' })
  process.argv[2] = resolve(out, 'normal')
  const a = await import('./mobile-loop.mjs?rock-delta=1')
  process.env.ROCK_ORDER = '1'
  process.argv[2] = resolve(out, 'reordered')
  const b = await import('./mobile-loop.mjs?rock-delta=2')
  const rows = a.comparison
  assert(rows.length > 0 && rows.length === b.comparison.length)
  for (const [i, row] of rows.entries()) {
    const alt = b.comparison[i]
    assert.deepEqual(row.key, alt.key)
    const stats = deltaStats(row.pixels, alt.pixels)
    console.log('PIXEL_DELTA', row.key.name, row.key.frame, JSON.stringify(stats))
  }
}
