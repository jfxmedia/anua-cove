import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import { checkpoint, trialPlan } from '../src/device-trials.js'
import { compareDeviceTrials, formatTrials } from '../tools/compare-device-trials.mjs'

function report(pc = false, quick = false) {
  const identity = {
    version: 'private-build',
    route: pc ? '/pc/' : '/gpu/',
    driver: 'private-gpu',
    browser: 'private-browser',
    effectScale: pc ? 'full' : 'balanced',
    reflections: pc ? 'standard' : 'adaptive',
    outputResolution: '800 × 600',
  }
  const data = { ...identity, quick, rows: [], skipped: [], elapsed: 0 }
  for (const step of trialPlan(quick)) {
    const { profile, mode } = step
    const q = new URLSearchParams(profile.query)
    const frames = (mode === 'walk' ? 1000 : 750) * (pc ? 2 : 1)
    const mean = pc ? 20 : 40
    const wave = { frames: frames / 3, mean }
    checkpoint(
      data,
      step,
      {
        ...identity,
        view: 'First person',
        shoreImplementation: 'WebAssembly',
        waterLayers: { surface: true, particleEffects: true },
        sections:
          mode === 'walk'
            ? { wade: { meanGpuFoliageDraws: 2 } }
            : { pass1: wave, pass2: wave, pass3: wave },
        cove: mode === 'walk' ? null : { motion: mode === 'motion' },
        resolution: profile.percent === 75 ? '600 × 450' : '800 × 600',
        renderPercent: profile.percent,
        samples: q.has('msaa') ? 0 : 4,
        upscale: q.get('upscale'),
        gi: 'Off',
        renderPath: Object.fromEntries(q),
        frames,
        fps: 1000 / mean,
        mean,
        p95: mean + 7,
        totals: { over50ms: 20 },
      },
      q.get('foamTransfer') ?? 'simd',
    )
  }
  return data
}

test('paired deltas use per-run stall fractions and preserve opposing changes', () => {
  const phone = report(false, true),
    pc = report(true, true)
  Object.assign(phone.rows[2], { frames: 1250, mean: 32, p95: 42, fps: 31.25, totals: { over50ms: 10 } })
  Object.assign(pc.rows[2], { frames: 1600, mean: 25, p95: 30, fps: 40, totals: { over50ms: 32 } })
  const result = compareDeviceTrials([phone, pc])
  const device = result.devices[0]
  assert.equal(device.completed, device.expected)
  assert.deepEqual(
    device.rows.find((r) => r.candidate === 'water'),
    {
      base: 'reference',
      candidate: 'water',
      pass: 1,
      mode: 'walk',
      meanMs: -8,
      p95Ms: -5,
      stallPoints: -1.2,
    },
  )
  assert.deepEqual(
    result.across.find((r) => r.candidate === 'water'),
    {
      base: 'reference',
      candidate: 'water',
      matches: 1,
      meanMs: [-8, 5],
      p95Ms: [-5, 3],
      stallPoints: [-1.2, 1],
    },
  )
  assert.doesNotMatch(JSON.stringify(result) + formatTrials(result), /private/)
})

test('skip missing comparisons without pooling different passes or modes', () => {
  const phone = report(),
    pc = report(true)
  const full = compareDeviceTrials([phone, pc])
  assert.equal(full.across.length, 12)
  assert.ok(full.across.every((r) => r.matches === 6))
  phone.rows = phone.rows.filter((r) => r.profile !== 'water' || r.mode === 'walk')
  pc.rows = pc.rows.filter((r) => r.profile !== 'water' || r.mode === 'motion')
  const partial = compareDeviceTrials([phone, pc])
  assert.equal(
    partial.across.some((r) => r.candidate === 'water'),
    false,
  )
  assert.match(formatTrials(partial), /partial/)
  phone.rows.length = 1
  assert.match(
    formatTrials(compareDeviceTrials([phone])),
    /reference \(absolute\)[\s\S]+No matched pairs/,
  )
})

test('sparse wave windows are flagged and only affected pairs are excluded', () => {
  const phone = report()
  const row = phone.rows.find((r) => r.profile === 'water' && r.mode === 'motion')
  row.sections.pass1.frames = 19
  const result = compareDeviceTrials([phone, report(true)])
  assert.match(formatTrials(result), /Sparse samples excluded for water\/1\/motion/)
  assert.equal(result.across.find((r) => r.candidate === 'water').matches, 5)
  assert.equal(result.across.find((r) => r.candidate === 'terrain').matches, 6)
})

test('software timing is labeled and excluded from hardware comparisons', () => {
  const pc = report(true)
  pc.driver = 'private SwiftShader Device'
  const result = compareDeviceTrials([pc, report()])
  assert.deepEqual(result.across, [])
  assert.match(formatTrials(result), /Software renderer/)
})

test('reject incomplete, duplicated, mismatched or prematurely repeated trials', () => {
  const phone = report(),
    pc = report(true)
  assert.throws(
    () => compareDeviceTrials([phone, { ...phone, route: '/pc/' }]),
    /Duplicate measurements/,
  )
  assert.throws(() => compareDeviceTrials([phone, { ...pc, route: '/gpu/' }]), /one phone/)
  assert.throws(() => compareDeviceTrials([phone, { ...pc, version: 'old' }]), /versions/)
  for (const [change, message] of [
    [{ frames: 10 }, /timings/],
    [{ totals: { over50ms: 1500 } }, /timings/],
    [{ samples: 0 }, /rendering profile/],
    [{ renderPath: { gpuFoliage: true } }, /feature configuration/],
    [{ resolution: '600 × 450' }, /resolution/],
    [{ effectScale: 'full' }, /export settings/],
    [{ pass: 2 }, /early repeat/],
    [{ mode: 'walk' }, /duplicate trial/],
  ]) {
    const run = report()
    Object.assign(run.rows[1], change)
    assert.throws(() => compareDeviceTrials([run]), message)
  }
})

test('CLI errors do not print paths or file contents', () => {
  const result = spawnSync(
    process.execPath,
    ['tools/compare-device-trials.mjs', 'private-file-missing'],
    { encoding: 'utf8' },
  )
  assert.equal(result.status, 1)
  assert.equal(result.stderr.trim(), 'Cannot read JSON export 1')
})
