// First-arrival times of a small shoreward wave, in seconds. Solve
// |grad tau|=1/c by fast sweeping. Corners and ledges delay sections
// of the front without affecting the scattered background wave train.
import { seaGrid, train } from '../src/wave-layout.js'
import { clamp, rng, smooth } from '../src/coast.js'
const { width: w, height: h, dx } = seaGrid,
  n = w * h
export function fronts(bytes, bed, open) {
  const delay = new Float64Array(n).fill(100)
  const cost = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    const x = seaGrid.x + ((i % w) + 0.5) * dx
    const d = Math.max(0.115, -bed[i] + 0.026),
      omega = 1.97
    // Intermediate depths at the outer boundary. In the inner swash
    // zone a minimum bore depth lets a thin front reach the dry slope.
    let k = omega / Math.sqrt(9.81 * d)
    for (let j = 0; j < 5; j++) {
      const a = Math.tanh(k * d)
      k -= (k * a - (omega * omega) / 9.81) / (a + k * d * (1 - a * a))
    }
    cost[i] = (dx * k) / omega
    if (i < w) delay[i] = x * 0.037 + 0.5 * cost[i]
  }
  for (let pass = 0; pass < 4; pass++) {
    for (const sx of [1, -1])
      for (const sz of [1, -1]) {
        for (let z = sz > 0 ? 1 : h - 1; z >= 1 && z < h; z += sz) {
          for (let x = sx > 0 ? 0 : w - 1; x >= 0 && x < w; x += sx) {
            const i = z * w + x
            if (!open[i]) continue
            const a = Math.min(x > 0 ? delay[i - 1] : 100, x < w - 1 ? delay[i + 1] : 100)
            const b = Math.min(delay[i - w], z < h - 1 ? delay[i + w] : 100)
            const delta = Math.abs(a - b),
              step = cost[i]
            const next =
              delta < step
                ? 0.5 * (a + b + Math.sqrt(2 * step * step - delta * delta))
                : Math.min(a, b) + step
            delay[i] = Math.min(delay[i], next)
          }
        }
      }
  }
  // Extrapolate only into the masked solid so the mesh meets the rock.
  for (let pass = 0; pass < 32; pass++) {
    const tmp = delay.slice()
    for (let i = w + 1; i < n - w - 1; i++) {
      if (delay[i] < 80) continue
      let count = 0,
        sum = 0
      for (const j of [i - 1, i + 1, i + w, i - w])
        if (tmp[j] < 80) {
          sum += tmp[j]
          count++
        }
      if (count) delay[i] = sum / count
    }
  }
  for (let i = 0; i < n; i++) {
    const q = clamp(Math.round((4 + delay[i]) * 3072), 0, 65535),
      j = 3 * (2 * n + i)
    bytes[j] = q >> 8
    bytes[j + 1] = q & 255
    bytes[j + 2] = Math.round(255 * (1 - smooth(0.008, 0.81, -bed[i])))
  }
  return { secondsAtCenter: [-10, -7, -4, -2, 0, 1].map((z) => [z, delay[(z + 12) * 8 * w + w / 2]]) }
}
// Continuous, seeded sequence. Construct a smooth train and its shoaling
// version from the same events. Each pulse subtracts a broad displacement
// with equal integrated area, so a group cannot lift the entire sea.
export function rollers(bytes) {
  const random = rng(train.seed)
  const periods = [],
    events = []
  const count = Math.round(train.period / 3.28)
  let total = 0,
    trend = 0
  for (let k = 0; k < count; k++) {
    trend = 0.54 * trend + 0.46 * (2 * random() - 1)
    const interval = 3.22 + 0.89 * trend + 1.84 * (random() - 0.5) + 0.19 * Math.sin(k * 2.03)
    periods.push(interval)
    total += interval
  }
  const times = periods.map((x) => (x * train.period) / total)
  let time = 0
  for (let k = 0; k < count; k++) {
    const a = (k * 2 * Math.PI) / count
    const set =
      0.57 + 0.24 * Math.cos(58 * a + 0.38) + 0.175 * Math.sin(87 * a + 1.09) + 0.095 * Math.cos(19 * a)
    const height = 0.036 + 0.094 * set + 0.031 * (random() - 0.43)
    const width = 0.54 * times[k] + 0.46 * times[(k + count - 1) % count]
    // On the shelf, shorten the rising side and give that time to the
    // trailing water. Keep the crest height and the paired trough area.
    // Bound the rise so its derivative still fits the signed rate lane.
    const front = 0.049 + 0.021 * random()
    const tail = 0.178 + 0.047 * random()
    const steepness = Math.max(0.84 * front, (0.7 * height) / width)
    const transfer = front - steepness
    events.push({
      time,
      height,
      width,
      steepness,
      tail: tail + transfer,
      // Lead slightly, leaving time for the crest to fall into the swash.
      lead: (width * transfer) / 3,
    })
    time += times[k]
  }
  const samples = train.stride * h,
    base = new Float64Array(samples),
    lip = base.slice(),
    rate = base.slice()
  function pulse(j, offset, amplitude, sigma, sharp) {
    const q = offset / sigma
    const f = amplitude * Math.exp(-0.5 * q * q)
    if (sharp) {
      lip[j] += f
      rate[j] -= (q * f) / sigma
    } else base[j] += f
  }
  for (const e of events) {
    const { time, height, width, steepness: f, tail: b, lead } = e
    for (let k = Math.floor((time - 8) * train.rate); k <= (time + 8) * train.rate; k++) {
      const j = (k + samples) % samples,
        d = k / train.rate - time
      // The drawdown precedes the crest. Let the water behind it stay
      // high into the next part of the cycle on both sides of the shelf.
      // Each negative Gaussian balances the two half-widths above it.
      const draw = d + 0.16 * width
      pulse(j, d, height, (d < 0 ? 0.154 : 0.215) * width, false)
      pulse(j, draw, (-height * (0.154 + 0.215)) / 0.7, 0.35 * width, false)
      pulse(j, d + lead, height, d < -lead ? f * width : b * width, true)
      pulse(j, draw, (-height * (f + b)) / 0.65, 0.325 * width, true)
    }
  }
  const pack = (x) => clamp(Math.round(128 + x), 0, 255)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * train.stride + x) % samples,
        j = 3 * (3 * n + y * w + x)
      bytes[j] = pack(base[i] * 1024)
      bytes[j + 1] = pack(lip[i] * 1024)
      bytes[j + 2] = pack(rate[i] * 140)
    }
  return {
    seed: train.seed,
    count,
    seconds: train.period,
    rate: train.rate,
    intervalRange: [Math.min(...times), Math.max(...times)],
    events: events.slice(0, 5),
  }
}
