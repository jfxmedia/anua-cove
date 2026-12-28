// Build the incoming wave field once per sea, before any worker copies it.
// Vary frequency continuously so the front, the return flow and their
// derivatives stay together. No list of arrivals or separately fired sets.
import { rng } from './coast.js'
import { train, seaGrid } from './wave-layout.js'

const samples = train.stride * seaGrid.height

// Smooth periodic noise for the speed and the energy envelope.
function modulation(random, seconds) {
  const n = Math.round(train.period / seconds)
  const knots = new Float64Array(n + 1)
  for (let j = 0; j < n; j++) knots[j] = 2 * random() - 1
  knots[n] = knots[0]
  function value(i) {
    const x = (i * n) / samples
    const j = Math.floor(x), f = x - j
    return knots[j] + (knots[j + 1] - knots[j]) * f * f * (3 - 2 * f)
  }
  return value
}

export function incidentSea(out, seed) {
  const random = rng(seed)
  const chop = modulation(random, 3.1), drift = modulation(random, 8.4)
  const groups = modulation(random, 7.4), variation = modulation(random, 2.3)
  const phase = random()
  const speed = (i) => 1 + .25 * chop(i) + .09 * drift(i)
  // Integrate a positive frequency around a 3.5 s period. Close the
  // phase exactly at the atlas seam without speeding up the last wave.
  const turns = new Float64Array(samples)
  let sum = 0
  for (let i = 0; i < samples; i++) {
    turns[i] = sum
    sum += speed(i)
  }
  const cycles = Math.round(sum / (3.5 * train.rate))
  const broad = new Float32Array(samples), lip = new Float32Array(samples)
  let meanBroad = 0, meanLip = 0
  for (let i = 0; i < samples; i++) {
    const turn = phase + turns[i] * (cycles / sum)
    const x = turn - Math.floor(turn + .5)
    const height = .103 + .034 * groups(i) + .018 * variation(i)
    // Periodic crest profiles meet with zero slope in the trough. On
    // the shelf steepen the leading face and lengthen the shoulder.
    const c = Math.cos(Math.PI * x), c2 = c * c, c4 = c2 * c2
    const c8 = c4 * c4, c16 = c8 * c8
    const draw = 1 + .4 * Math.cos(2 * Math.PI * (x + .16))
    broad[i] = height * ((x < 0 ? c4 : c2) - .4375 * draw)
    lip[i] = height * ((x < 0 ? c16 * c16 : c2 * c) - .28218 * draw)
    meanBroad += broad[i]
    meanLip += lip[i]
  }
  // Cancel the residual setup from speed and amplitude modulation.
  // All consumers share exactly the same quantized waves and rise rate.
  meanBroad /= samples
  meanLip /= samples
  const pack = (v) => Math.max(0, Math.min(255, Math.round(128 + v)))
  for (let i = 0; i < samples; i++) {
    const slope = (lip[(i + 1) % samples] - lip[i ? i - 1 : samples - 1]) * train.rate * .5
    out[4 * i] = pack((broad[i] - meanBroad) * 1024)
    out[4 * i + 1] = pack((lip[i] - meanLip) * 1024)
    out[4 * i + 2] = pack(slope * 140)
  }
}
