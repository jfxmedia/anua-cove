import { clamp, rng } from './coast.js'
import { grackleNote } from './grackle-voice.js'
import { canopyNote } from './canopy-calls.js'
import { riverNote } from './river-calls.js'
import { clips } from './sound-clips.js'

// One context, one master. Mono sources use equal-power stereo panners.
// Short-lived sounds never compete with the continuous sea for a voice.
const rate = 24000
export const banks = ['contacts', 'sea', 'wash', 'creek', 'leaves', 'calls']

export async function loadBank(decoder, name) {
  const file = 'cove-' + name + '.ogg'
  const response = await fetch(globalThis.anuaFiles?.[file] || './assets/' + file)
  if (!response.ok) throw Error('Missing sound ' + name)
  return decoder.decodeAudioData(await response.arrayBuffer())
}

// A few damped air-pocket resonances give foam and the collapsing cavity
// texture. Radii are estimates in metres, independent of the spray count.
function bubbles(ctx, seed) {
  const random = rng(12051 + seed)
  const out = ctx.createBuffer(1, Math.floor(rate * 0.4), rate)
  const data = out.getChannelData(0)
  for (let i = 0; i < (seed ? 30 : 68); i++) {
    const radius = (seed ? 0.001 : 0.00145) * (0.84 + 7.4 * random() ** 2),
      at = Math.floor(rate * 0.22 * random() ** 2),
      decay = 0.007 + 0.016 * random(),
      amp = (0.3 + 0.7 * random()) * Math.exp((-10 * at) / rate),
      phase = 2 * Math.PI * (3.26 / radius)
    // Two recursive envelopes avoid doing an exponential per sample on the first gesture.
    const release = Math.exp(-1 / (rate * decay)),
      attack = Math.exp(-1550 / rate)
    let amplitude = amp,
      ramp = 1
    for (let j = 0; j < rate * 0.12; j++) {
      const t = j / rate
      data[at + j] += amplitude * Math.sin(phase * t * (1 + 0.31 * t)) * (1 - ramp)
      amplitude *= release
      ramp *= attack
    }
  }
  const rms = Math.sqrt(data.subarray(0, 1920).reduce((v, x) => v + x * x, 0) / 1920)
  for (let i = 0; i < data.length; i++) data[i] *= 0.0794 / rms
  return out
}

// One repeatable bed for the unresolved impacts. Short noise bursts
// overlap a softer hiss. Wrap each decay so the loop has no seam.
function rainNoise(ctx) {
  const random = rng(43523)
  const out = ctx.createBuffer(1, rate * 4, rate)
  const samples = out.getChannelData(0)
  let low = 0
  for (let i = 0; i < samples.length; i++) {
    const white = random() - .5
    low += .18 * (white - low)
    samples[i] = .044 * white + .25 * low
  }
  for (let i = 0; i < 1550; i++) {
    const at = Math.floor(random() * samples.length)
    const decay = .978 + .015 * random()
    let gain = .05 + .26 * random() ** 4
    for (let j = 0; j < 450; j++) {
      samples[(at + j) % samples.length] += gain * (random() - .5)
      gain *= decay
    }
  }
  return out
}

export function soundMixer(ctx, sounds, now = () => ctx.currentTime) {
  const mix = ctx.createGain(),
    air = ctx.createBiquadFilter(),
    limit = ctx.createWaveShaper()
  const tracks = new Map(),
    shots = new Set()
  const stats = { peak: 0, started: 0, dropped: 0 }
  const calls = { alarm: grackleNote(ctx, true, rate), contact: grackleNote(ctx, false, rate) }
  const pockets = [bubbles(ctx, 0), bubbles(ctx, 1), bubbles(ctx, 2)]
  mix.gain.value = 0
  air.type = 'lowpass'
  air.Q.value = -3
  air.frequency.value = 17000
  air.connect(mix)
  limit.curve = Float32Array.from({ length: 4097 }, (_, k) => {
    const x = k / 2048 - 1
    return Math.abs(x) < 0.4 ? x : Math.sign(x) * (0.4 + 0.31 * Math.tanh((Math.abs(x) - 0.4) / 0.31))
  })
  limit.oversample = '2x'
  mix.connect(limit).connect(ctx.destination)

  function voice(buffer, pitch, pan, cutoff, wet) {
    const src = ctx.createBufferSource(),
      filter = ctx.createBiquadFilter(),
      gain = ctx.createGain(),
      panner = ctx.createStereoPanner()
    src.buffer = buffer
    src.playbackRate.value = pitch
    filter.type = 'lowpass'
    filter.frequency.value = cutoff
    filter.Q.value = -3
    gain.gain.value = 0
    panner.pan.value = clamp(pan, -1, 1)
    src
      .connect(filter)
      .connect(gain)
      .connect(panner)
      .connect(wet ? mix : air)
    return { src, gain: gain.gain, pan: panner.pan, cutoff: filter.frequency }
  }

  function fade(v, time) {
    v.gain.cancelScheduledValues(time)
    v.gain.setTargetAtTime(0, time, 0.006)
    v.src.stop(time + 0.035)
  }

  // Keep synthesis out of the asset count used to resume interrupted decoding.
  let patter
  function loop(id, bank, level, pan, cutoff, pitch, offset, wet = false) {
    if (bank === 'rain' && !patter && level >= .008) patter = rainNoise(ctx)
    const buffer = bank === 'rain' ? patter : sounds[bank]
    if (!buffer) return
    const time = now()
    let v = tracks.get(id)
    // Retire inaudible loops. Start at their current phase on approach.
    if (level < 0.008 && !v) return
    if (!v) {
      v = voice(buffer, pitch, pan, cutoff, wet)
      v.src.loop = true
      v.src.start(time, (offset + time * pitch) % buffer.duration)
      tracks.set(id, v)
      stats.peak = Math.max(stats.peak, shots.size + tracks.size)
    }
    if (level >= 0.005) v.last = time
    if (time - v.last > 1.5) {
      fade(v, time)
      tracks.delete(id)
      return
    }
    v.gain.setTargetAtTime(level, time, 0.11)
    v.pan.setTargetAtTime(clamp(pan, -1, 1), time, 0.044)
    v.cutoff.setTargetAtTime(cutoff, time, 0.085)
    return true
  }

  // Start now or shortly after a real contact. The shared sprite contains
  // silence between sounds. Never allow playback to run into the next clip.
  function play(key, level, pitch, pan, cutoff, options = {}) {
    const { delay = 0, priority = 1, trim = 0, length = Infinity, point, wet = false } = options
    // Cache wildlife notes on first use, off the startup path.
    const generated = typeof key === 'number' ? pockets[key]
      : clips[key] ? null : (calls[key] ??= riverNote(ctx, key, rate) ?? canopyNote(ctx, key, rate))
    const buffer = generated ?? sounds.contacts
    if (!buffer || level < 0.003) return
    const offset = generated ? 0 : clips[key][0] / rate + trim
    const duration = Math.min(length, (generated ? buffer.duration : clips[key][1] / rate - trim) / pitch)
    if (duration < 0.012) return
    const time = now(),
      start = time + delay
    for (const v of shots) if (v.end <= time) shots.delete(v)
    if (shots.size >= Math.min(14, 24 - tracks.size)) {
      let quiet
      for (const v of shots) if (!quiet || v.rank < quiet.rank) quiet = v
      if (quiet.rank >= priority + level) {
        stats.dropped++
        return
      }
      fade(quiet, time)
      shots.delete(quiet)
    }
    const v = voice(buffer, pitch, pan, cutoff, wet)
    v.point = point
    v.elevated = options.elevated
    v.end = start + duration
    v.rank = priority + level
    v.gain.setValueAtTime(0, start)
    v.gain.linearRampToValueAtTime(level, start + 0.003)
    v.gain.setValueAtTime(level, v.end - Math.min(duration * 0.4, 0.055))
    v.gain.linearRampToValueAtTime(0, v.end)
    v.src.start(start, offset)
    v.src.stop(v.end)
    v.src.onended = () => shots.delete(v)
    shots.add(v)
    stats.started++
    stats.peak = Math.max(stats.peak, shots.size + tracks.size)
  }

  return {
    play,
    loop,
    stats,
    follow(p) {
      const t = now(),
        c = Math.cos(p.yaw),
        s = Math.sin(p.yaw)
      for (const v of shots) {
        if (v.end <= t) {
          shots.delete(v)
          continue
        }
        if (!v.point) continue
        const dx = v.point.x - p.x,
          dz = v.point.z - p.z,
          dy = v.elevated ? v.point.y - p.y : 0
        v.pan.setTargetAtTime((0.86 * (c * dx - s * dz)) / Math.max(1.65, Math.hypot(dx, dy, dz)), t, 0.04)
      }
    },
    volume(percent) {
      mix.gain.setTargetAtTime(7.4 * (percent / 100) ** 1.35, now(), percent ? 0.08 : 0.008)
    },
    immerse(under) {
      air.frequency.setTargetAtTime(under ? 480 : 17000, now(), under ? 0.042 : 0.085)
    },
    clear() {
      const t = now()
      for (const v of shots) fade(v, t)
      for (const v of tracks.values()) fade(v, t)
      shots.clear()
      tracks.clear()
    },
    get active() {
      return tracks.size + shots.size
    },
  }
}
