// Offline pilot. Record fields in order: current RGB, clamped history RGB,
// supersampled reference RGB, Stage 3 weight, max change, pixel travel,
// contrast, scale, surface tag, compatible coverage. RGB uses stored light.
// node tools/train-history.mjs captures/history.ndjson captures/candidate.json
import { createReadStream } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { createInterface } from 'node:readline'
import { pathToFileURL } from 'node:url'

const unit = (v) => v >= 0 && v <= 1
const tags = [1, 2, 3, 5, 6, 7, 8]
const group = (s) => ({ 5: 'foliage', 6: 'water', 7: 'bed', 8: 'foam' })[s[14]] ?? 'rigid'

function valid(s) {
  return Array.isArray(s) && s.length === 16 && s.every(Number.isFinite) &&
    s.slice(0, 11).every(unit) && s[11] >= 0 && unit(s[12]) && s[13] > 0 && s[13] <= 1 &&
    tags.includes(s[14]) && s[15] > 0 && s[15] <= 1
}

function randomSource(seed) {
  return () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
}

// Independent reservoirs bound pilot memory without letting validation rows
// influence even the training RNG. Keep each entire camera run on one side.
export async function dataset(lines, limit = 65536, evaluation = false) {
  const train = [], validation = [], sequences = new Map()
  const fitRandom = randomSource(98), testRandom = randomSource(21)
  const counts = { train: 0, validation: 0 }
  const heldPaths = []
  let signature, line = 0
  for await (const text of lines) {
    ++line
    if (!text.trim()) continue
    const { sequence, frame, split, samples, signature: stamp = 'legacy' } = JSON.parse(text)
    if (typeof stamp !== 'string' || (stamp !== 'legacy' && !/^[a-f0-9]{64}$/.test(stamp)))
      throw Error('Invalid replay signature at line ' + line)
    signature ??= stamp
    if (signature !== stamp) throw Error('Mixed replay signatures. Keep incompatible batches separate.')
    if (typeof sequence !== 'string' || !sequence.trim() || !Array.isArray(samples) ||
        !Number.isSafeInteger(frame) || frame < 0 || !['train', 'validation'].includes(split))
      throw Error('Invalid frame at line ' + line)
    if (!sequences.has(sequence)) sequences.set(sequence, { split, frames: new Set() })
    const run = sequences.get(sequence)
    if (run.split !== split) throw Error('Sequence crosses train and validation splits')
    if (run.frames.has(frame)) throw Error('Repeated frame at line ' + line)
    run.frames.add(frame)
    const into = split === 'train' ? train : validation
    const random = split === 'train' ? fitRandom : testRandom
    for (const s of samples) {
      if (!valid(s)) throw Error('Invalid history sample at line ' + line)
      const seen = ++counts[split]
      const i = seen <= limit ? seen - 1 : Math.floor(random() * seen)
      if (i < limit) {
        into[i] = s
        if (split === 'validation') heldPaths[i] = sequence
      }
    }
  }
  if (!validation.length) throw Error('Need held-out samples')
  if (!evaluation && !train.length) throw Error('Need training samples')
  // Report the very same reservoir as the aggregate, including paths with
  // no surviving rows. Keep path identifiers out of saved checkpoints.
  const tracks = new Map()
  for (const [name, run] of sequences) if (run.split === 'validation') tracks.set(name, [])
  validation.forEach((sample, i) => tracks.get(heldPaths[i]).push(sample))
  return { train, validation, counts, tracks, signature }
}

// 10 inputs plus bias, one hidden layer and a scalar output. The final
// residual is bounded by w(1-w), so the model cannot revive rejected history
// or extrapolate outside the two colors. Inputs never include the reference.
const width = 11
export function historyLayout(version) {
  const compact = version === 'cove-history-v2'
  if (!compact && version !== 'cove-history-v1') throw Error('Invalid history model')
  const hidden = compact ? 4 : 8
  return { compact, hidden, head: width * hidden, size: (width + 1) * hidden + 1 }
}
// Let steady terrain accumulate jittered samples normally. Ease in the
// learned correction over the first quarter of an input pixel of motion.
// The hull and thrown stone have independent transforms.
function blendRange(s, compact) {
  const range = s[9] * (1 - s[9])
  if (!compact || s[14] !== 1) return range
  const t = Math.max(0, Math.min(1, (s[11] - .03125) / (.25 - .03125)))
  return range * t * t * (3 - 2 * t)
}
function features(s, compact) {
  // The original rows all have scale .5. Use the size of the correction
  // remaining after clipping instead of learning a spurious scale bias.
  const clipped = Math.max(Math.abs(s[3] - s[0]), Math.abs(s[4] - s[1]), Math.abs(s[5] - s[2]))
  return [
    s[9], Math.min(1, s[10] * 8), Math.min(1, s[11] / 16), Math.min(1, s[12] * 4),
    compact ? Math.min(1, clipped * 16) : s[13],
    s[15], +(s[14] === 5), s[14] === 7 ? -1 : s[14] === 8 ? .5 : +(s[14] === 6),
    (s[0] + s[1] + s[2]) / 3, (s[3] + s[4] + s[5] - s[0] - s[1] - s[2]) / 3, 1,
  ]
}
const activate = (x, compact) => compact ? Math.max(-1, Math.min(1, x)) : Math.tanh(x)
const derivative = (y, compact) => compact ? Number(Math.abs(y) < 1) : 1 - y*y
function forward(weights, x, h, { compact, size, hidden, head }) {
  let sum = weights[size - 1]
  for (let i = 0; i < hidden; ++i) {
    let dot = 0
    for (let j = 0; j < width; ++j) dot += x[j] * weights[i * width + j]
    h[i] = activate(dot, compact)
    sum += weights[head + i] * h[i]
  }
  return activate(sum, compact)
}

export function predict(model, s) {
  if (!tags.includes(s[14]) || s[9] <= 0 || s[15] <= 0) return 0
  const layout = historyLayout(model.version)
  // No supervised samples of exposed foam in the first fit.
  if (layout.compact && s[14] === 8) return s[9]
  const offset = forward(model.weights, features(s, layout.compact), new Float64Array(layout.hidden), layout)
  return s[9] + blendRange(s, layout.compact) * offset
}

export function trainHistory(samples, version = 'cove-history-v1') {
  const layout = historyLayout(version)
  const { compact, size, hidden, head } = layout
  const random = randomSource(421)
  // Zero output layer reproduces the Stage 3 baseline at initialization.
  const w = Float64Array.from({ length: size }, (_, i) => (i < head ? random() - 0.5 : 0))
  const g = new Float64Array(size), m = new Float64Array(size), v = new Float64Array(size)
  const h = new Float64Array(hidden)
  const rows = samples.filter(s => !compact || s[14] !== 8)
    .map(s => ({ s, x: features(s, compact), range: blendRange(s, compact) }))
  if (!rows.length) throw Error('Need eligible training samples')
  let step = 0
  for (let epoch = 0; epoch < 24; ++epoch) {
    for (let i = rows.length - 1; i > 0; --i) {
      const j = Math.floor(random() * (i + 1))
      ;[rows[i], rows[j]] = [rows[j], rows[i]]
    }
    for (let start = 0; start < rows.length; start += 128) {
      const count = Math.min(128, rows.length - start)
      g.fill(0)
      for (let k = start; k < start + count; ++k) {
        const { s, x, range } = rows[k]
        const out = forward(w, x, h, layout)
        const blend = s[9] + range * out
        // Differentiate the actual RGB reconstruction loss through the mix.
        let slope = 0
        for (let c = 0; c < 3; ++c) {
          const delta = s[c + 3] - s[c]
          const error = s[c] + blend * delta - s[c + 6]
          // Smooth absolute error at one output code plus a quadratic
          // penalty on large errors. Keep the original MSE fit reproducible.
          slope += compact
            ? (error / Math.sqrt(error * error + 1 / (255 * 255)) + 12 * error) * delta
            : error * delta
        }
        const d = ((compact ? 1 : 2) / (3 * count)) * slope * range * derivative(out, compact)
        g[size - 1] += d
        for (let i = 0; i < hidden; ++i) {
          g[head + i] += d * h[i]
          const grad = d * w[head + i] * derivative(h[i], compact)
          for (let j = 0; j < width; ++j) g[i * width + j] += grad * x[j]
        }
      }
      // Adam with bias correction and a short learning rate decay.
      ++step
      const rate = 0.012 * (1 - epoch / 24)
      const a = 1 - 0.9 ** step, b = 1 - 0.999 ** step
      for (let i = 0; i < size; ++i) {
        m[i] = 0.9 * m[i] + 0.1 * g[i]
        v[i] = 0.999 * v[i] + 0.001 * g[i] * g[i]
        w[i] -= (rate * m[i] / a) / (Math.sqrt(v[i] / b) + 1e-10)
      }
    }
  }
  return { version, weights: Array.from(w, Math.fround) }
}

export function evaluateHistory(model, samples) {
  const { size } = historyLayout(model.version)
  if (!Array.isArray(model.weights) ||
      model.weights.length !== size || !model.weights.every(Number.isFinite))
    throw Error('Invalid history model')
  const stats = {}
  for (const s of samples) {
    const blend = predict(model, s)
    for (const key of ['all', group(s)]) {
      const row = (stats[key] ??= { samples: 0, baselineMae: 0, mae: 0, baselineMse: 0, mse: 0 })
      ++row.samples
      for (let c = 0; c < 3; ++c) {
        const error = s[c] - s[c + 6], delta = s[c + 3] - s[c]
        const baseline = error + delta * s[9], candidate = error + delta * blend
        row.baselineMae += Math.abs(baseline)
        row.mae += Math.abs(candidate)
        row.baselineMse += baseline * baseline
        row.mse += candidate * candidate
      }
    }
  }
  for (const row of Object.values(stats))
    for (const key of ['baselineMae', 'mae', 'baselineMse', 'mse']) row[key] /= row.samples * 3
  return stats
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , input, output, mode, ...extra] = process.argv
  if (!input || !output || (mode && !['--compact', '--evaluate'].includes(mode)) || extra.length)
    throw Error('Usage: node tools/train-history.mjs samples.ndjson model.json [--compact|--evaluate]')
  const evaluating = mode === '--evaluate'
  const lines = createInterface({ input: createReadStream(input), crlfDelay: Infinity })
  const { train, validation, counts, tracks, signature } = await dataset(lines, undefined, evaluating)
  const model = evaluating ? JSON.parse(await readFile(output, 'utf8'))
    : trainHistory(train, mode === '--compact' ? 'cove-history-v2' : 'cove-history-v1')
  if (signature === 'legacy') console.warn('Unversioned pilot data. Verify its source before reuse.')
  if (evaluating && (model.signature ?? 'legacy') !== signature)
    throw Error('Model and samples use different replay signatures')
  const report = {
    counts,
    train: evaluateHistory(model, train),
    validation: evaluateHistory(model, validation),
  }
  // An offline candidate, even if it loses. Never promote automatically or
  // include any captured colors, sequence names or paths in the checkpoint.
  if (!evaluating) await writeFile(output, JSON.stringify({ ...model, signature, report }) + '\n', { flag: 'wx', mode: 0o600 })
  const heldOut = Array.from(tracks, ([sequence, rows]) => ({
    sequence, samples: rows.length, ...evaluateHistory(model, rows),
  }))
  console.log(JSON.stringify({ ...report, signature, heldOut }, null, 2))
}
