import { rng, smooth } from './coast.js'
import { isNight } from './day.js'

// Original approximations. Duration, then the start, shoulder and end of
// each pitch glide in Hz. The same envelope drives the bill and the sound.
const notes = {
  seet: [0.118, 3340, 4510, 4930],
  suu: [0.134, 4630, 4020, 2970],
  twitter: [0.081, 3180, 4860, 3670],
  kew: [0.185, 1520, 1490, 1120],
  chup: [0.11, 1460, 1660, 1330],
}

function envelope(kind, u) {
  return smooth(0, kind === 'kew' ? 0.24 : 0.09, u) * smooth(1, 0.52, u)
}

// Generate one syllable at a time. A bird that leaves the branch can cut
// short even a six-second trogon song without a long sample playing on.
export function canopyNote(ctx, kind, rate) {
  if (!notes[kind]) return
  const [span, from, shoulder, to] = notes[kind]
  const n = Math.round(rate * span)
  const out = ctx.createBuffer(1, n, rate)
  const data = out.getChannelData(0)
  const noise = rng(n)
  const whistle = kind === 'kew' || kind === 'chup'
  const turn = 2 * Math.PI / rate
  let phase = 0
  for (let i = 0; i < n; i++) {
    const u = i / n, breath = noise() - 0.5
    const glide = from + (shoulder - from) * smooth(0, 0.33, u) + (to - shoulder) * smooth(0.33, 1, u)
    const flutter = Math.sin(turn * i * (whistle ? 27 : 83 + 24 * u))
    phase += turn * (glide + (whistle ? 9 : 85) * flutter + (whistle ? 32 : 175) * breath)
    const tone = Math.sin(phase) + (whistle ? 0.31 : 0.16) * Math.sin(2 * phase)
    const colour = whistle ? 0.12 * Math.sin(3 * phase) : 0.17 * breath + 0.16 * flutter * tone
    data[i] = (whistle ? 0.21 : 0.15) * envelope(kind, u) * (tone + colour)
  }
  return out
}

function sing(b, t, kind, pitch) {
  const source = { x: b.x, y: b.y + (b.species === 'trogon' ? 0.095 : 0.064), z: b.z }
  b.voice = { at: t, source, kind, pitch }
}

const ready = b => b && b.state === 'watch' && !b.air && !b.feed && !b.carry

// Livezey's Pipeline Road key describes high rising/falling tanager pairs
// and a steady 2–3 whistles/s for the trogon, with slower, sharper calls.
// Reply probability and the longer quiet intervals at noon are game choices.
function duet(pair, trogon, seed) {
  let random, next, lastAlarm, singer, reply, count, index, period

  function reset(t) {
    random = rng((trogon ? 51771 : 83136) + seed + Math.floor(t))
    next = t + 6 + 15 * random()
    singer = null
    lastAlarm = -Infinity
  }

  function alarm(b, t) {
    if (t - lastAlarm < 6) return
    lastAlarm = t
    singer = null
    next = t + 21 + 19 * random()
    if (!b.carry) sing(b, t, trogon ? 'chup' : 'twitter', 1 + 0.07 * random())
  }

  function start(b, answer) {
    singer = b
    reply = answer
    index = 0
    if (trogon) {
      count = answer ? 2 + Math.floor(random() * 3) : 15 + Math.floor(random() * 6)
      period = answer ? 0.75 + 0.12 * random() : 0.36 + 0.055 * random()
    } else {
      count = answer ? 2 : 4 + 2 * Math.floor(random() * 3)
      period = 0.165 + 0.024 * random()
    }
  }

  function step(t, hour, night) {
    if (night) {
      singer = null
      next = Math.max(next, t + 6)
      return
    }
    if (t < next) return
    if (!singer) {
      const lead = random() < (trogon ? 0.78 : 0.5) ? 0 : 1
      const bird = ready(pair[lead]) ? pair[lead] : pair[1 - lead]
      if (!ready(bird)) {
        next = t + 2 + 4 * random()
        return
      }
      start(bird, false)
    }
    if (ready(singer)) {
      const kind = trogon ? (reply ? 'chup' : 'kew')
        : index % 2 ? 'suu' : index > 0 && random() < 0.46 ? 'twitter' : 'seet'
      const pitch = (singer === pair[0] ? 0.97 : 1.03) + (random() - 0.5) * (trogon ? 0.022 : 0.083)
      sing(singer, t, kind, pitch)
      if (++index < count) {
        next = t + period + (trogon ? random() * 0.014 : index % 2 ? 0 : 0.064 + 0.15 * random())
        return
      }
      const mate = singer === pair[0] ? pair[1] : pair[0]
      if (!reply && ready(mate) && random() < 0.68) {
        start(mate, true)
        next = t + 0.48 + (trogon ? 1.65 : 0.65) * random()
        return
      }
    }
    const midday = smooth(8, 11, hour) * smooth(16.5, 13.5, hour)
    next = t + (1 + 1.6 * midday) * ((trogon ? 29 : 18) + 26 * random())
    singer = null
  }
  return { reset, step, alarm }
}

export function canopyCalls(birds) {
  const pairs = []
  for (let i = 0; i < birds.length; i += 2) {
    pairs.push(duet(birds.slice(i, i + 2), birds[i].species === 'trogon', i < 4 ? 0 : i * 7919))
  }
  function reset(t = 0, first = 0, end = birds.length) {
    for (let i = first; i < end; i++) {
      birds[i].voice = null
      birds[i].gape = 0
      if (!(i % 2)) pairs[i >> 1].reset(t)
    }
  }
  function step(t, player, hour) {
    const night = isNight(hour)
    for (let i = 0; i < pairs.length; i++)
      if (birds[2 * i].active !== false) pairs[i].step(t, hour, night)
    for (const b of birds) {
      b.gape = 0
      if (!b.voice) continue
      const { at, source, kind, pitch } = b.voice
      const u = (t - at) * pitch / notes[kind][0]
      if (night || b.carry || u < 0 || (u >= 1 && t - at > 0.16) ||
          (source.x - player.x) ** 2 + (source.z - player.z) ** 2 > 90 ** 2) b.voice = null
      else b.gape = envelope(kind, u)
    }
  }
  reset()
  return { reset, step, alarm: (b, t) => pairs[b.id >> 1].alarm(b, t) }
}
