import { course } from './upper-course.js'
import { crownClosure } from './crown-cover.js'
import { flowFraction, showerAt, leafLoad } from './rain-cycle.js'
import { clamp, land, pigments, smooth, trail, rng } from './coast.js'
import { creekAt, creekPath, falls, landing } from './jungle-creek.js'
import { entryProfile } from './entry-flow.js'
import { clips } from './sound-clips.js'
import { barriers, bearing, sampleBand, shoreSensors, streamPower } from './sound-field.js'
import { nearbySources } from './shore-pages.js'

const { sin, max, min, hypot } = Math
const falloff = (d, reach) => 1 / (1 + (d / reach) ** 1.85)

// Sample the steady upper current about once per metre. Blend adjacent
// bends so a listener between two arms never hears the stream jump sides.
const bends = creekPath.filter((_, i) => i % 4 === 0)
  .concat(course.filter((_, i) => i % 7 === 0))
  .map(({ x, z, level }) => {
    const { vx, vz } = creekAt(x, z)
    return { x, z, level, gain: 0.19 * hypot(vx, vz) }
  })

function upperCreek(p, lower, power, strength, sites) {
  let x = 0,
    z = 0,
    h = 0,
    gain = 0,
    sum = 0
  for (const b of sites) {
    const d2 = (b.x - p.x) ** 2 + (b.z - p.z) ** 2
    if (d2 >= 49) continue
    const w = (1 / (1 + d2) - 1 / 50) ** 2
    x += w * (b.x - lower.x)
    z += w * (b.z - lower.z)
    h += w * (b.level - 0.28)
    gain += w * b.gain
    sum += w
  }
  const blend = smooth(lower.z, lower.z + 4, p.z)
  const u = blend / (sum || 1)
  return {
    x: lower.x + u * x,
    z: lower.z + u * z,
    h: 0.28 + u * h,
    gain: (1 - blend) * power + u * gain * strength * smooth(0, 0.02, sum),
  }
}

// The same interface drives the live context and the offline listening test.
// Free Look moves the listener; normal zoom keeps it on the body. Immersion follows
// the rendered eye, including the third-person boom crossing the surface.
export function soundScene(view, player, bus, seed) {
  let p = player
  const { swash, water, colliders, camera, grackle, riverBirds, canopyBirds } = view
  const rainRandom = rng(16111)
  const random = rng(seed),
    last = {},
    rocks = barriers(colliders)
  const { bands: coveBands, streams, outer } = shoreSensors(swash)
  // Keep the original source order and true distance tests. The fixed
  // sites only need to be gathered again when the listener crosses a tile.
  const nearbyOuter = nearbySources(outer, 17)
  const nearbyBends = nearbySources(bends, 7)
  // Footstep-only listeners have shore data but no waterfall renderer.
  const nearbyRunoff = nearbySources(water?.wash?.ledges ?? [], 4)
  const bands = []
  const stats = { steps: 0, wet: 0, stones: 0, crests: 0, slaps: 0, drips: 0, dives: 0, scans: 0 }
  let scan = -Infinity,
    first = -Infinity,
    second = -Infinity,
    nextDrip = 0,
    nextBubble = 0,
    nextTap = 0,
    raining = false,
    lastLanding = -Infinity,
    immersed = false,
    wake = 0

  function pick(id, choices) {
    const k = Math.floor(random() * choices.length)
    const j = choices[k] === last[id] ? (k + 1) % choices.length : k
    return (last[id] = choices[j])
  }

  function footfall(x, z, heading, side, t, force, stone = false) {
    // Both soles make marks on a jump landing. Give them one heavier attack.
    if (force > 1.3) {
      if (t === lastLanding) return
      lastLanding = t
      side = 0
    }
    const y = land(x, z),
      depth = stone ? 0 : swash.level(x, z, t) - y
    const wet = stone ? 0 : swash.sample(x, z),
      soil = stone ? 0 : pigments(x, z, y)[0]
    const pan = side * 0.13,
      leg = side < 0 ? 'L' : 'R'
    const variant = pick(leg, [1, 2, 3])
    stats.steps++
    if (depth < 0.14) {
      const pitch = (0.96 + 0.115 * random()) * (1 - 0.12 * wet - 0.14 * (force - 1))
      const level = (0.24 + 0.06 * random()) * force * (1 - 0.33 * wet) * (1 - smooth(0, 0.14, depth))
      bus.play(
        leg + variant,
        level,
        pitch,
        pan,
        depth > 0.009 ? 1250 : 4600 + 4750 * soil - 1350 * wet,
        { priority: 3 },
      )
      if (soil > 0.35 && depth < 0.009)
        bus.play(
          (side < 0 ? 'R' : 'L') + pick('leaf', [1, 2, 3]),
          soil * 0.066,
          1.27 + random() * 0.15,
          pan,
          9800,
          { delay: 0.033 },
        )
    }
    if (depth <= 0.009) return
    stats.wet++
    const deep = smooth(0, 0.38, depth)
    const key = 'drop' + pick('step', deep > 0.6 ? [2, 8, 10, 11, 13, 15] : [2, 3, 6, 8, 14, 15])
    const gain = force * (0.115 + 0.107 * smooth(0, 0.105, depth))
    bus.play(key, gain, (1.08 + random() * 0.14) * (1 - 0.32 * deep), pan, 10300 - 3400 * deep, {
      priority: 3,
      trim: max(0, clips[key][2] - 0.079),
    })
    if (deep > 0.1)
      bus.play('drop' + pick('drain', [5, 6, 14]), gain * 0.41, 0.82 + random() * 0.18, -pan, 7450, {
        delay: 0.12 + random() * 0.075,
      })
    if (deep > 0.45) bus.play((variant % 2) + 1, 0.05, 1.1 - 0.2 * deep, pan, 7100, { delay: 0.042 })
  }

  function impact(x, z, t, amp, b) {
    // Wet steps already reached footfall. Their second callback only adds
    // the visible wavelet. Untagged impacts include strokes and takeoff.
    if (b?.kind === 'foot' || (!b && t === lastLanding)) return
    const r = bearing(p, x, z, 0, rocks)
    if (b?.kind !== 'stone') {
      const pan = clamp(r.pan * 1.35, -0.65, 0.65)
      bus.play(
        'drop' + pick('stroke', [2, 8, 10, 13, 15]),
        min(0.32, 0.4 * amp),
        0.74 + 0.25 * random(),
        pan,
        7900,
        { priority: 2 },
      )
      return
    }
    const { energy, delay, closure } = entryProfile(b.vx, b.vy, b.vz, b.depth, b)
    const level = (energy * (1 - r.block * 0.41)) / (1 + 0.079 * r.d)
    const arrival = r.d / 343,
      point = { x, z }
    stats.stones++
    bus.play('entry', 0.77 * level, 1.13 - 0.11 * energy, r.pan, 10500 - 6700 * r.block, {
      priority: 4,
      point,
      delay: arrival,
      trim: 0.027,
    })
    bus.play(0, 0.53 * level, 1.08 - 0.16 * energy, r.pan, 6800, {
      priority: 3,
      point,
      delay: arrival + 0.012,
    })
    if (closure > .08) {
      bus.play('drop11', 0.5 * level * closure, 1.02, r.pan, 8200, {
        priority: 3,
        point,
        delay: arrival + delay,
        trim: 0.24,
      })
      bus.play(2, 0.35 * level * closure, 0.82, r.pan, 8800, { point, delay: arrival + delay + 0.02 })
    }
    for (let j = 0; j < 5 * energy; j++) {
      const dt = 0.16 + random() * 0.64
      bus.play(
        'drop' + pick('returns', [3, 5, 6, 14]),
        level * (0.12 - 0.123 * dt),
        0.99 + random() * 0.45,
        r.pan + (random() - 0.5) * 0.39,
        7800,
        { delay: arrival + dt, length: 0.23 },
      )
    }
  }

  function breaker(t, x, z, slap, power) {
    if (t - second < 0.45 || hypot(x - p.x, z - p.z) > (slap ? 8.6 : 15)) return
    const r = bearing(p, x, z, 0.2, rocks)
    second = first
    first = t
    const group = slap ? 'slap' : 'crest',
      key = group + pick(group, [1, 2, 3, 4])
    const trim = max(0, clips[key][2] - (slap ? 0.18 : 0.43))
    const gain = falloff(r.d, slap ? 4 : 6.6) * (1 - 0.44 * r.block) * clamp(power, 0.75, 1.3)
    stats[slap ? 'slaps' : 'crests']++
    bus.play(
      key,
      gain * (slap ? 0.218 : 0.41),
      (slap ? 1.03 : 0.89) + random() * 0.17,
      0.86 * r.pan,
      (11800 * (1 - 0.74 * r.block)) / (1 + 0.033 * r.d),
      { priority: 0, delay: r.d / 343, point: { x, z }, trim },
    )
  }

  function runoff(t) {
    if (t < nextDrip) return
    let best = 0,
      outlet
    for (const a of nearbyRunoff(p)) {
      if (a.load < 0.08 || Math.abs(a.x - p.x) > 4 || Math.abs(a.z - p.z) > 4) continue
      const weight = (a.load * a.flow) / (1 + (a.x - p.x) ** 2 + (a.z - p.z) ** 2)
      if (weight <= best || swash.level(a.x, a.z, t) >= a.y - 0.012) continue
      best = weight
      outlet = a
    }
    nextDrip = t + 0.1
    if (best < 0.012) return
    const r = bearing(p, outlet.x, outlet.z, outlet.y)
    nextDrip += 0.16 + random() * 0.61
    stats.drips++
    bus.play(
      'drop' + pick('drips', [3, 6, 14]),
      0.106 * Math.sqrt(best),
      1.23 + random() * 0.4,
      r.pan,
      9200,
      { delay: 0.055, priority: 0 },
    )
  }

  function source(x, z, h, level, reach, cutoff, width, spread = 0, height = 0) {
    const direct = level * falloff(hypot(x - p.x, z - p.z, height), reach)
    if (direct < 0.007) return { gain: 0, pan: 0, hz: cutoff }
    const r = bearing(p, x, z, h, rocks)
    const gain = direct * (1 - 0.37 * r.block)
    const hz = (cutoff * (1 - 0.74 * r.block) * (0.78 + 0.22 * r.facing)) / (1 + 0.04 * r.d)
    return { gain, pan: r.pan * width + spread, hz: max(480, hz) }
  }

  function bed(id, bank, x, z, h, level, reach, cutoff, width, pitch, offset, spread) {
    const { gain, pan, hz } = source(x, z, h, level, reach, cutoff, width, spread)
    bus.loop(id, bank, gain, pan, hz, pitch, offset)
  }

  function perchedCalls(group, t, lastScan, small) {
    for (const b of group?.birds ?? []) {
      const call = b.voice
      if (!call || call.at <= lastScan || call.at > t || t - call.at >= 0.16) continue
      const { x, y, z } = call.source
      const d = hypot(x - p.x, y - p.y, z - p.z)
      const trogon = b.species === 'trogon'
      const level = small ? 0.22 * smooth(26, 16, d) : (trogon ? 0.36 : 0.32) * smooth(84, 55, d)
      const reach = small ? 4 : trogon ? 14 : 10
      const width = max(1.65, hypot(x - p.x, z - p.z)) / max(1.65, d)
      const v = source(x, z, y, level, reach, 14500, width, 0, y - p.y)
      if (!v.gain) continue
      // The listener can be on the far side of a fold in the hillside.
      // Muffle each note using the trail and ridge between its endpoints.
      let ridge = 0
      const steps = Math.ceil(d / 4)
      for (let i = 1; i < steps; i++) {
        const u = i / steps
        const h = land(p.x + (x - p.x) * u, p.z + (z - p.z) * u)
        ridge = max(ridge, smooth(-0.4, 1.4, h - p.y - u * (y - p.y)))
      }
      bus.play(call.kind, v.gain * (1 - 0.54 * ridge), call.pitch, v.pan, v.hz * (1 - 0.67 * ridge), {
        priority: 1, point: call.source, elevated: true, delay: max(0, d / 343 - (t - call.at)),
      })
    }
  }

  function update(t, hour, listener) {
    p = listener || player
    const lastScan = scan
    const dt = t - scan
    if (dt >= 0 && dt < 0.059) return
    scan = t
    stats.scans++
    bus.follow(p)
    for (const b of grackle?.birds ?? []) {
      const call = b.voice
      if (call && call.at > lastScan && call.at <= t && t - call.at < 0.16) {
        const { x, y, z } = call.source
        const alarm = call.kind === 'alarm'
        const v = source(x, z, y + 0.14, alarm ? 0.44 : 0.34, alarm ? 8 : 6, 12800, 1, 0, y + 0.14 - p.y)
        bus.play(call.kind, v.gain, call.pitch, v.pan, v.hz, { priority: 1, point: call.source })
      }
      if (b.splashAt > lastScan && b.splashAt <= t && t - b.splashAt < 0.12) {
        const { x, y, z } = b.position
        const v = source(x, z, y + 0.04, 0.08, 3, 11500, 1)
        bus.play('drop3', v.gain, 1.36, v.pan, v.hz, { priority: 0 })
      }
    }
    for (const b of riverBirds?.birds ?? []) {
      const call = b.voice
      if (!call || call.at <= lastScan || call.at > t || t - call.at >= 0.16) continue
      const { x, y, z } = call.source
      const tick = b.species === 'kingfisher'
      const v = source(x, z, y, tick ? 0.29 : 0.38, tick ? 4 : 7, 13500, 1, 0, y - p.y)
      if (v.gain) bus.play(call.kind, v.gain, call.pitch, v.pan, v.hz, { priority: 1, point: call.source })
    }
    perchedCalls(canopyBirds, t, lastScan, false)
    perchedCalls(view.todies, t, lastScan, true)
    const splash = riverBirds?.splash
    if (splash && splash.at > lastScan && splash.at <= t && t - splash.at < 0.12) {
      const { x, y, z, power } = splash
      const v = source(x, z, y + 0.04, 0.066 + power * 0.52, 3, 11500, 1, 0, y - p.y)
      if (v.gain) bus.play('drop3', v.gain, 1.5 - power, v.pan, v.hz, { priority: 0, point: splash })
    }
    const eye = camera.position
    const depth = swash.level(eye.x, eye.z, t) - eye.y
    const under = depth > (immersed ? -0.045 : 0.045)
    if (under !== immersed) {
      immersed = under
      bus.immerse(under)
      if (under) {
        stats.dives++
        nextBubble = t + 0.42
        bus.play(0, 0.37, 0.64, 0, 3200, { wet: true, priority: 3 })
      } else bus.play('drop8', 0.24, 0.78, 0, 8400, { priority: 2 })
    }
    if (under && t >= nextBubble) {
      bus.play(
        pick('air', [1, 2]),
        0.075 + 0.07 * p.effort,
        0.53 + random() * 0.39,
        random() * 0.6 - 0.3,
        3900,
        { wet: true },
      )
      nextBubble = t + 0.45 + random() * 1.6
    }

    // Reuse the original two surf voices. Their sources follow nearby
    // breaking fronts around the island rather than staying in the inlet.
    bands.length = 0
    let nearest = null,
      range = Infinity
    if (swash.sectors?.outer)
      for (const b of nearbyOuter(p)) {
        const d = (p.x - b.x) ** 2 + (p.z - b.z) ** 2
        if (d > 17 ** 2) continue
        if (d < range) {
          nearest = b
          range = d
        }
        bands.push(b)
      }
    if (!nearest || (Math.abs(p.x) < 23 && p.z > -14 && p.z < 15)) bands.push(...coveBands)
    let activity = 0
    for (const b of bands) {
      sampleBand(b, swash)
      activity += b.power
      if (b.crest(b.power, t)) breaker(t, b.waveX, b.waveZ, false, b.power / 0.45)
      if (b.slap(b.attack, t)) breaker(t, b.hitX, b.hitZ, true, b.attack / 0.068)
    }
    runoff(t)
    const forest = smooth(-6, 2, p.z - trail(p.x)) * smooth(0.16, 0.9, land(p.x, p.z))
    const high = 12600 * (1 - 0.63 * forest)
    const pulse = activity / bands.length
    const outside = nearest && range < 14 ** 2
    const x = outside ? nearest.x - 2 * nearest.fx : 0
    const z = outside ? nearest.z - 2 * nearest.fz : 0
    bed(
      'west',
      'sea',
      outside ? x - 4 * nearest.fz : -6,
      outside ? z + 4 * nearest.fx : -4,
      0.1,
      0.32 + 0.41 * pulse,
      15,
      high,
      0.56,
      1,
      1.5,
      -0.22,
    )
    bed(
      'east',
      'wash',
      outside ? x + 4 * nearest.fz : 7,
      outside ? z - 4 * nearest.fx : -3,
      0.1,
      0.23 + 0.47 * pulse,
      12,
      high,
      0.56,
      1,
      1.2,
      0.22,
    )
    // The retreat is broad. Blend the nearest shore sections on each side.
    for (let j = 0; j < 2; j++) {
      let x = 0,
        z = 0,
        sum = 0
      for (const b of bands) {
        const w = clamp((b.wash - 0.074) * 1.7) * falloff(hypot(p.x - b.x, p.z - b.z), 4.3)
        const power = w * (j ? smooth(-4, 4, b.x - p.x) : smooth(4, -4, b.x - p.x))
        x += b.x * power
        z += b.z * power
        sum += power
      }
      const r = bearing(p, x / (sum || 1), z / (sum || 1), 0.12, rocks)
      bus.loop(
        'retreat' + j,
        'wash',
        min(sum, 0.46) * (1 - 0.42 * r.block),
        r.pan * 0.81,
        9900 * (1 - 0.73 * r.block),
        0.91 + j * 0.065,
        7 + 17 * j,
      )
    }
    const creekGain = Math.sqrt(flowFraction(t))
    for (const [i, s] of streams.entries()) {
      const power = streamPower(swash.spring, s)
      const upstream = i === 0 && p.z > s.z ? upperCreek(p, s, power, creekGain, nearbyBends(p)) : null
      const voice = source(
        upstream?.x ?? s.x,
        upstream?.z ?? s.z,
        upstream?.h ?? 0.28,
        upstream?.gain ?? power,
        3.35,
        11900,
        0.82,
      )
      if (i === 1) {
        // The falls and the lower bend now overlap. Screen each position
        // separately, then share a loop in proportion to received power.
        const d = hypot(p.x - landing, p.z - falls.z)
        const jets = source(landing, falls.z, falls.y, 0.33 * creekGain * smooth(21, 13, d), 3.75, 11600, 0.74)
        if (jets.gain > 0) {
          voice.gain = hypot(voice.gain, jets.gain)
          const share = (jets.gain / voice.gain) ** 2
          voice.pan += share * (jets.pan - voice.pan)
          voice.hz += share * (jets.hz - voice.hz)
        }
      }
      bus.loop('stream' + i, 'creek', voice.gain, voice.pan, voice.hz, 0.88 + i * 0.063, i * 7.3)
    }
    // Local stereo rain and sparser, heavier taps under a loaded crown.
    // Keep the stream of random footsteps and animal calls independent.
    const rain = showerAt(t, p.x, p.z)
    const retained = leafLoad(t, p.x, p.z)
    if (rain || retained || raining) {
      const crown = crownClosure(water.surfaceMaterial?.uniforms?.ridgeCover?.value, p.x, p.y, p.z)
      const level = under ? 0 : rain ** .78 * (.40 - .15 * crown)
      const cutoff = 10600 - 3500 * crown
      if (rain || raining) {
        const left = bus.loop('rainLeft', 'rain', level, -.64, cutoff, .94, .4)
        const right = bus.loop('rainRight', 'rain', level, .64, cutoff, 1.07, 2.7)
        // Keep sending zero during the mixer's retirement delay.
        raining = left || right || rain > 0
      }
      const taps = .37 * rain + .63 * crown * retained
      if (!under && taps > .012 && (t >= nextTap || dt < 0)) {
        bus.play(rainRandom() < .5 ? 'drop5' : 'drop14', .025 + .052 * taps,
          1.14 + .55 * rainRandom(), 1.7 * rainRandom() - .85, cutoff, { priority: 0 })
        nextTap = t + (.045 + .25 * rainRandom()) / (.13 + taps)
      }
    }
    const gust = 0.9 + 0.1 * sin(0.93 * p.x + 0.49 * p.z - 1.87 * t) + .38 * rain
    const day = smooth(5.4, 6.7, hour) * smooth(18.75, 17.45, hour)
    bed('palms', 'leaves', -4, 17, 4, gust * (0.08 + 0.33 * forest), 18, 9900, 0.6, 0.96, 5)
    bed('grove', 'leaves', 9, 19, 6, 0.086 + 0.26 * forest, 18, 9800, 0.65, 1.07, 19)
    bed('birds', 'calls', -4.7, 14.2, 5, day * 0.12, 9.5, 12300, 0.9, 1, 8)
    bed('pool', 'calls', 10.3, 16.9, 4, day * 0.094, 8.6, 12200, 0.86, 0.96, 20)
    const strength = water.wavelets.wake.pose?.strength || 0
    wake = max(strength, wake * Math.exp(-max(0, dt) * 2.4))
    bus.loop('wake', 'creek', 0.125 * wake, 0.08 * sin(t * 2.4), 6700, 1.17, 14)
    bus.loop('below', 'sea', under ? 0.39 + 0.1 * p.effort : 0, 0, 780, 0.59, 26, true)
  }

  return { footfall, impact, update, stats }
}
