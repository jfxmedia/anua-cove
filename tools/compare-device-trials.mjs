// Local exports only. Never include paths, browser details or raw samples in output.
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { modes, profiles, trialPlan } from '../src/device-trials.js'
import { coveRepeats, sparseCove } from '../src/telemetry.js'

// Each pair is baseline then candidate. The last comparison changes several settings.
const pairs = [
  ['scalar', 'reference'],
  ...['water', 'foliage', 'terrain', 'native-stack', 'scaled'].map(id => ['reference', id]),
  ['scaled', 'control'],
  ['control', 'reconstruction'],
  ['control', 'stack-control'],
  ['stack-control', 'combined'],
  ['reconstruction', 'combined'],
  ['reference', 'combined'],
]
const key = (profile, pass, mode) => [profile, pass, mode].join('/')
const stalled = r => 100 * r.totals.over50ms / r.frames
const requireValue = (condition, message) => {
  if (!condition) throw Error(message)
}

function checkProfile(r, prefix) {
  const { percent: scale, query } = profiles.find(p => p.id === r.profile)
  const q = new URLSearchParams(query)
  const dimensions = String(r.outputResolution).match(/^(\d+)\s*×\s*(\d+)$/)
  const expected = dimensions?.slice(1).map(v => Math.round(v * scale / 100)).join('×')
  requireValue(dimensions && Number(dimensions[1]) > 1 && Number(dimensions[2]) > 1 &&
    String(r.resolution).replaceAll(' ', '') === expected && r.renderPercent === scale,
    prefix + 'wrong resolution')
  requireValue(r.samples === (q.has('msaa') ? 0 : 4) && r.upscale === q.get('upscale') &&
    r.foamTransfer === (q.get('foamTransfer') ?? 'simd') && r.gi === 'Off' &&
    r.effectScale && r.reflections && r.renderPath, prefix + 'wrong rendering profile')
  for (const flag of ['adaptiveWater', 'gpuFoliage', 'clusterLod'])
    requireValue(!!r.renderPath[flag] === q.has(flag), prefix + 'unexpected feature configuration')
}

function summarize(report, index) {
  const label = 'Device ' + (index + 1)
  requireValue(report?.version && ['/gpu/', '/pc/'].includes(report.route) &&
    typeof report.driver === 'string' && report.driver.trim() && Array.isArray(report.rows) && report.rows.length,
    label + ' needs a device trial export with completed rows')
  const byKey = new Map(), targets = new Map(), sparse = []
  let settings, elapsed = -1
  for (const [i, r] of report.rows.entries()) {
    const prefix = label + ', row ' + (i + 1) + ' — '
    requireValue([1, 2].includes(r?.pass) && profiles.some(p => p.id === r.profile) && modes.includes(r.mode),
      prefix + 'unrecognized trial')
    requireValue(!report.quick || (r.pass === 1 && r.mode === 'walk'), prefix + 'wrong quick mode')
    const id = key(r.profile, r.pass, r.mode)
    requireValue(!byKey.has(id), prefix + 'duplicate trial')
    requireValue(Number.isFinite(r.elapsed) && r.elapsed >= 0 && r.elapsed > elapsed, prefix + 'invalid play time')
    elapsed = r.elapsed
    const first = byKey.get(key(r.profile, 1, r.mode))
    requireValue(r.pass === 1 || r.elapsed - (first?.elapsed ?? 0) >= 600, prefix + 'early repeat')
    const stalls = r.totals?.over50ms
    requireValue(Number.isInteger(r.frames) && r.frames > 0 &&
      [r.mean, r.p95, r.fps].every(n => Number.isFinite(n) && n > 0) &&
      Number.isInteger(stalls) && stalls >= 0 && stalls <= r.frames &&
      Math.abs(r.mean * r.fps - 1000) < 5 && (r.mode !== 'walk' || r.mean * r.frames >= 36000),
      prefix + 'invalid or incomplete timings')
    checkProfile(r, prefix)
    for (const field of ['outputResolution', 'effectScale', 'reflections'])
      requireValue(report[field] == null || report[field] === r[field], prefix + 'export settings changed')
    if (!targets.has(r.renderPercent)) targets.set(r.renderPercent, r.effectSizes)
    requireValue(isDeepStrictEqual(targets.get(r.renderPercent), r.effectSizes), prefix + 'effect sizes changed')
    const path = r.renderPath
    const fixed = [r.outputResolution, r.effectScale, r.reflections, r.waterLayers, r.shoreImplementation,
      path.sea, path.textures, path.samplers, path.astc, path.compressedMaps]
    settings ??= fixed
    requireValue(isDeepStrictEqual(settings, fixed), prefix + 'device settings changed')
    // A sparse wave can distort P95 even when the entire run looks long enough.
    const beach = r.mode !== 'walk'
    if (beach) requireValue(Object.keys(r.sections ?? {}).length === coveRepeats &&
      Object.values(r.sections).every(s => Number.isInteger(s?.frames) && Number.isFinite(s.mean)),
      prefix + 'missing beach sections')
    const tooFew = r.frames < 20 || (beach && sparseCove(r.sections))
    if (tooFew) sparse.push(id)
    byKey.set(id, tooFew ? null : r)
  }
  const reference = [...byKey.values()].filter(r => r?.profile === 'reference').map(r => ({
    pass: r.pass, mode: r.mode, meanMs: r.mean, p95Ms: r.p95, stallPoints: stalled(r),
  }))
  const rows = []
  for (const [base, candidate] of pairs) for (const pass of [1, 2]) for (const mode of modes) {
    const a = byKey.get(key(base, pass, mode)), b = byKey.get(key(candidate, pass, mode))
    if (!a || !b) continue
    rows.push({
      base, candidate, pass, mode,
      meanMs: b.mean - a.mean, p95Ms: b.p95 - a.p95, stallPoints: stalled(b) - stalled(a),
    })
  }
  const software = /swiftshader|llvmpipe|lavapipe|software|basic render|\bwarp\b/i.test(report.driver)
  return { label, route: report.route, software, sparse, completed: byKey.size,
    expected: trialPlan(report.quick).length, reference, rows }
}

export function compareDeviceTrials(reports) {
  requireValue(reports.length === 1 || reports.length === 2, 'Usage: node tools/compare-device-trials.mjs A.json [B.json]')
  const devices = reports.map(summarize)
  const across = []
  if (devices.length === 2) {
    const [a, b] = reports
    requireValue(a.version === b.version, 'Different game versions')
    const timings = report => report.rows.map(r => [r.frames, r.mean, r.p95, r.totals.over50ms])
    requireValue(!isDeepStrictEqual(timings(a), timings(b)), 'Duplicate measurements across exports')
    requireValue(a.route !== b.route, 'Need one phone route and one PC route')
    if (!devices.some(d => d.software)) for (const [base, candidate] of pairs) {
      const rows = []
      for (const a of devices[0].rows) {
        if (a.base !== base || a.candidate !== candidate) continue
        const b = devices[1].rows.find(r =>
          r.base === base && r.candidate === candidate && r.pass === a.pass && r.mode === a.mode)
        if (b) rows.push(a, b)
      }
      // Show the range of paired changes. Never pool frames across devices or routes.
      if (!rows.length) continue
      function range(field) {
        const values = rows.map(r => r[field])
        return [Math.min(...values), Math.max(...values)]
      }
      across.push({
        base, candidate, matches: rows.length / 2,
        meanMs: range('meanMs'), p95Ms: range('p95Ms'), stallPoints: range('stallPoints'),
      })
    }
  }
  return { devices, across }
}

export function formatTrials({ devices, across }) {
  const lines = [
    'Candidate minus baseline. Lower is better. Stall changes are percentage points of frames over 50 ms.',
    'Pass 1 is the initial sequence. Pass 2 repeats each test after at least ten minutes of foreground play.',
    'Reference to combined is a package comparison. Device identity, thermal state and visual quality are unverified.',
  ]
  const fmt = n => Array.isArray(n) ? n.map(fmt).join('..') : n.toFixed(2)
  const line = r => [
    r.base ? r.base + ' -> ' + r.candidate : 'reference (absolute)', r.pass ?? r.matches, r.mode ?? 'pairs',
    fmt(r.meanMs), fmt(r.p95Ms), fmt(r.stallPoints)].join('\t')
  for (const d of devices) {
    lines.push('', d.label + ' ' + d.route + ' — ' + d.completed + '/' + d.expected + ' trials' +
      (d.completed < d.expected ? ' (partial)' : ''))
    if (d.software) lines.push('Software renderer. Excluded from physical comparisons.')
    if (d.sparse.length) lines.push('Sparse samples excluded for ' + d.sparse.join(', '))
    lines.push('Comparison\tPass\tMode\tMean ms\tP95 ms\tStalls % or Δpp', ...d.reference.map(line), ...d.rows.map(line))
    if (!d.rows.length) lines.push('No matched pairs yet.')
  }
  if (devices.length === 2) {
    lines.push('', across.length ? 'Across both devices, ranges for matched pairs (6 for a full trial)' :
      'No complete cross-device comparisons.', ...across.map(line))
  }
  return lines.join('\n')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const reports = await Promise.all(process.argv.slice(2).map(async (file, i) => {
      try { return JSON.parse(await readFile(file, 'utf8')) }
      catch { throw Error('Cannot read JSON export ' + (i + 1)) }
    }))
    console.log(formatTrials(compareDeviceTrials(reports)))
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
