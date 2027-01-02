import { rng, smooth } from './coast.js'

// Original calls. Each element sets onset, duration, three points on
// the pitch contour in Hz, and strength. The kiskadee leans hard on KIS.
// Its partner can answer with the same phrase in a different register.
// One buffer per fast tody trill keeps the ticks closer together than
// the sound scene's polling interval, even on a slow frame.
const trill = drop => Array.from({ length: 7 }, (_, i) => [
  i * 0.049, 0.041, 4180 - drop * i, 4620 - drop * i, 3740 - drop * i, 0.94 - i * 0.037,
])
const phrases = {
  kiskadee: [
    [0, 0.159, 3066, 3690, 2250, 1],
    [0.205, 0.11, 1830, 2280, 1650, 0.6],
    [0.349, 0.231, 1980, 2980, 2376, 0.86],
  ],
  protest: [[0, 0.176, 2310, 3520, 1630, 0.92]],
  kingfisher: [
    [0, 0.052, 3370, 4050, 2620, 1],
    [0.13, 0.047, 3610, 3920, 2510, 0.82],
  ],
  rattle: Array.from({ length: 5 }, (_, i) =>
    [0.092 * i, 0.058, 3010, 3840 - i * 40, 2890, 1 - 0.067 * i]),
  todyTick: [[0, 0.069, 3810, 4980, 3120, 1]],
  todyTrill: trill(116),
  todyRoll: trill(0),
}

export function riverCall(b, t, mode) {
  const king = b.species === 'kingfisher'
  const alarm = mode === 'alarm'
  const kind = king ? (alarm ? 'rattle' : 'kingfisher') : (alarm ? 'protest' : 'kiskadee')
  const pitch = (king ? 1 : b.id ? 1.036 : 0.958) + 0.023 * Math.sin(7.8 * t)
  const source = { x: b.x, y: b.y + (king ? 0.075 : 0.104), z: b.z }
  b.callAt = t
  b.voice = { at: t, kind, pitch, source }
}

// The jaw continues to follow the syllables with the sound turned off.
export function callGape(b, t) {
  if (!b.voice) return 0
  const elapsed = (t - b.voice.at) * b.voice.pitch
  if (elapsed > 0.6) return 0
  for (const [onset, span, , , , strength] of phrases[b.voice.kind]) {
    const a = (elapsed - onset) / span
    if (a >= 0 && a < 1) return strength * smooth(0, 0.16, a) * smooth(1, 0.62, a)
  }
  return 0
}

// A breathy subharmonic roughens the sustained calls. The short ticks
// instead have a percussive attack followed by a rapidly dying ring.
export function riverNote(ctx, kind, rate) {
  const notes = phrases[kind]
  if (!notes) return
  const [last, span] = notes.at(-1)
  const out = ctx.createBuffer(1, Math.ceil(rate * (last + span + 0.02)), rate)
  const data = out.getChannelData(0)
  const noise = rng(22761)
  const tick = kind === 'kingfisher' || kind === 'rattle' || kind.startsWith('tody')
  for (const [at, duration, start, top, end, strength] of notes) {
    const offset = Math.round(at * rate)
    const n = Math.floor(duration * rate)
    const rasp = tick ? 0.74 : kind === 'protest' ? 0.42 : 0.13
    let phase = 0
    for (let i = 0; i < n; i++) {
      const t = i / rate, u = i / n
      const f = start + (top - start) * smooth(0, 0.34, u) + (end - top) * smooth(0.36, 1, u)
      const air = noise() - 0.5
      const flutter = Math.sin(2 * Math.PI * t * (45 + u * 24))
      phase += 2 * Math.PI * (f + 41 * flutter + 96 * air) / rate
      const envelope = tick
        ? smooth(0, 0.037, u) * Math.exp(-4.2 * u) * smooth(1, 0.85, u)
        : smooth(0, 0.08, u) * smooth(1, 0.63, u) * (0.87 + 0.13 * flutter)
      const tone = Math.sin(phase) + 0.27 * Math.sin(2 * phase) +
        (tick ? 0.19 * Math.sin(1.46 * phase) : 0.46 * Math.sin(phase * 0.5))
      data[offset + i] = (tick ? 0.26 : 0.15) * strength * envelope * (tone + rasp * air)
    }
  }
  return out
}
