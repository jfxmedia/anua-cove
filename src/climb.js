import { clamp, smooth } from './coast.js'
import { lift, lean } from './climb-motion.js'
import { findRoute, shelfRoutes, clearAscent, locate } from './climb-route.js'
import { nearby } from './collisions.js'

const { sin, cos, min, max, abs, hypot } = Math
const mix = (a, b, f) => a + (b - a) * f

// A 40 ms velocity ramp at the boundaries between travel and loading.
// Outside the ramp this is exactly max(0, t), with no cumulative drift.
const ramp = (t) => (t <= -0.02 ? 0 : t >= 0.02 ? t : (t + 0.02) ** 2 / 0.08)

// Timed contacts in the approach frame, in metres. Equal adjacent targets
// are planted in world space. A monotone cubic keeps the weight moving
// between keys without overshooting a narrow ledge.
function sample(keys, t, out) {
  let i = 0
  while (i < keys.length - 2 && keys[i + 1][0] < t) i++
  const a = keys[i],
    b = keys[i + 1],
    prev = keys[i - 1],
    next = keys[i + 2]
  const dt = b[0] - a[0],
    u = clamp((t - a[0]) / dt),
    s = u * u * (3 - 2 * u)
  for (let j = 1; j < a.length; j++) {
    const m = (b[j] - a[j]) / dt
    const l = prev ? (a[j] - prev[j]) / (a[0] - prev[0]) : 0
    const r = next ? (next[j] - b[j]) / (next[0] - b[0]) : 0
    const v1 = l * m > 0 ? (2 * l * m) / (l + m) : 0,
      v2 = r * m > 0 ? (2 * r * m) / (r + m) : 0
    out[j - 1] = mix(a[j], b[j], s) + dt * u * (1 - u) * ((1 - u) * v1 - u * v2)
  }
}

function path(r) {
  const { rise: h, side: lead, end, lip, front } = r
  const step = r.kind === 'step'
  const tall = r.kind === 'wall'
  const arms = [[], []],
    legs = [[], []]
  const body = []
  // Pelvis position, trunk lean, axial rotation and side bend.
  function hip(t, d, y, x = 0, lean = 0.08, twist = 0, bank = 0) {
    body.push([t, d, y, x, lean, twist, bank])
  }
  const reach = (keys, t, point) => keys.push([t, ...point])
  const hold = (keys, t) => keys.push([t, ...keys.at(-1).slice(1)])
  const stance = (s, d, y) => [d + 0.017 - 0.036 * s, y + 0.073, 0.123 * s, 0, 1]
  const relaxed = (s, d, y) => [d + 0.04, y + 0.89, 0.31 * s, 0, 0]
  // Search a narrow strip for real projecting holds rather than guessing
  // the wall plane from its bounding ellipse.
  function contact(y, x, foot, at = 0) {
    let best,
      score = Infinity
    const b = []
    if (at) sample(body, at, b)
    for (const offset of at ? [0, -0.06, -0.12, -0.18, -0.24] : [0, 0.047, -0.047, 0.092, -0.092]) {
      const f = r.face(y + offset, x)
      const length = at ? hypot(f - 0.062 - b[0] - 0.485 * sin(b[3]), y + offset - b[1] - 0.512) : 0
      const cost = f * 0.29 + abs(offset) * 0.75 + max(0, length - 0.48) * 5
      if (f > -0.32 && cost < score && f < lip + 0.39) {
        best = [f - (foot ? 0.176 : 0.061), y + offset, x, foot ? 0.23 : 1, 1]
        score = cost
      }
    }
    return best
  }
  // Look toward the far side first so the palm can take body weight
  // as the shoulders move over the ledge. Keep the target on the scan.
  function replant(s, hand) {
    for (const [d, x] of [
      [lip + 0.399, 0.354],
      [end + 0.111, 0.316],
      [end + 0.066, 0.258],
      [end, 0.193],
    ]) {
      const top = r.height(d, s * x)
      if (abs(top - h) < 0.12) return [d, top + 0.067, s * x, 0.139, 1]
    }
    return hand
  }
  const shelf = (s, x) => {
    for (const u of [0.03, 0.08, 0.135, 0.19, 0.24]) {
      const d = lip + u
      const y = r.height(d, s * x)
      if (abs(y - h) < 0.19) {
        // Pitch the fingers along the next palm length of stone.
        const rise = clamp(r.height(d + 0.135, s * x) - y, 0, 0.125)
        return [d - 0.031, y + 0.063 + 0.23 * rise, s * x, 0.137 + 4.86 * rise, 1]
      }
    }
    return null
  }
  const approach = max(0, front - (step ? 0.36 : 0.452))
  // A jumper is already driving into the face.
  const entry = r.catchDuration
    ? r.catchDuration * (tall ? 0.88 : 0.58)
    : (step ? 0.112 : tall ? 0.246 : 0.177) + approach * 0.38
  hip(0, 0, 0.92)
  // The scan may bell out above its base. Leave room for the head
  // before the climber commits weight to the first pair of holds.
  const clearance = (y) =>
    min(r.face(y) - 0.301, r.face(y + 0.415) - 0.253, r.face(y + 0.653) - 0.249, lip - 0.18)
  // Reserve space for the bent leg below the rib cage, including
  // asymmetry across a sloped face. The chest leans toward the grip.
  function setback(y) {
    const head = clearance(y)
    const near = min(r.face(y - 0.145, -0.211), r.face(y - 0.145, 0.211))
    return max(head - 0.213, min(head - 0.115, near - 0.451))
  }
  hip(
    entry,
    step ? approach - 0.035 : min(approach - 0.015, max(-0.21, setback(0.795))),
    r.catchDuration ? 0.92 + clamp(r.arrival * 0.048, -0.12, 0.08) : 0.795,
    -0.052 * lead,
    step ? 0.33 : tall ? 0.334 : 0.39,
    0.08 * lead,
  )
  const high = max(0.83, h - 0.78)
  const count = tall ? Math.ceil((high - 0.816) / 0.244) : 0
  const beat = 0.635
  const grab = entry + (tall ? 0.34 : r.catchDuration ? 0.132 : 0.219) + beat * count
  const press = grab + 0.285 + 0.132 * hypot(lip - front, 0.4)
  const mount = press + 0.55,
    finish = mount + 0.92
  const duration = step ? entry + 0.5 + 0.42 * h : finish
  // The contact keys use the source clip clock. Speed up travel between
  // holds but reserve the whole jump blend and the loaded two-hand press.
  const settle = r.catchDuration || 0
  const planted = step ? 0 : 0.24
  const free = duration - settle - planted
  const pace = 1 - ((step ? 0.1 : 0.165) * duration) / free
  let extra = 0
  // Settle into the wall and alternate weight between feet. The chest is
  // near the surface while the loaded hip turns in under the reaching arm.
  if (tall) {
    for (let i = 0; i <= count; i++) {
      const y = mix(0.816, high, i / count)
      const dir = lead * (i % 2 ? -1 : 1)
      const d = setback(y)
      if (!Number.isFinite(d) || d < -0.77) return false
      const t = entry + 0.235 + i * beat
      if (i) {
        const [, d0, y0] = body.at(-1)
        // One retimed CMU push. Load the old foot, transfer to the
        // opposite hip and settle slightly when the lifted foot catches.
        for (const frame of [1, 3, 5, 7, 9]) {
          const f = lift[frame][0]
          const shift = dir * (2 * f - 1)
          hip(
            t - beat + beat * 0.84 * (frame / 10),
            mix(d0, d, f),
            mix(y0, y, f),
            shift * 0.046,
            0.41 + 0.071 * sin(Math.PI * f),
            -shift * 0.214,
            shift * 0.076,
          )
        }
      }
      hip(t, d, y, dir * 0.046, 0.41, -dir * 0.214, dir * 0.076)
    }
  }
  if (step) {
    const at = (f) => entry + (duration - entry) * f
    hip(at(0.31), max(approach, lip - 0.235), 0.83 + 0.16 * h, -lead * 0.056, 0.41, 0.16 * lead)
    hip(at(0.61), lip + 0.015, 0.8 + 0.69 * h, lead * 0.053, 0.32, -0.09 * lead)
    hip(at(0.86), end - 0.04, h + 0.886, lead * 0.034, 0.16)
  } else {
    // Re-time the kneel, gather and stand from the reverse ledge
    // transfer. A low lip needs a deeper initial hinge at the waist.
    const loadY = max(0.72, h - 0.705)
    const close = tall
      ? body.at(-1)[1]
      : max(approach - 0.23, min(front - 0.432, lip - 0.457, setback(loadY)))
    hip(grab, close, loadY, -lead * 0.028, h < 1.1 ? 0.74 : 0.345, 0.11 * lead)
    const waist = max(0.728, h - 0.24)
    const support = (y) => r.face(y, -lead * 0.22)
    const pull = min(lip - 0.438, r.face(waist) - 0.428, support(waist - 0.16) - 0.427)
    hip(press, pull, waist, -lead * 0.046, h < 1.1 ? 0.84 : lean[0], -0.16 * lead, 0.064 * lead)
    hip(
      press + 0.19,
      min(lip - 0.405, r.face(h - 0.12) - 0.411, support(h - 0.214) - 0.413),
      h + 0.066,
      -lead * 0.039,
      lean[1],
      -0.15 * lead,
      0.105 * lead,
    )
    hip(press + 0.355, lip - 0.304, h + 0.29, -lead * 0.01, lean[2], -0.047 * lead, 0.116 * lead)
    // A broad scan can jut out below waist height. Limit the mean
    // horizontal speed as the hips cross this part of the shelf.
    extra = max(0, abs(body.at(-1)[1] - body.at(-2)[1]) / (3.45 * pace) - 0.165)
    hip(mount, lip - 0.115, h + 0.413, lead * 0.025, lean[3] * 0.87, 0.11 * lead, 0.085 * lead)
    hip(mount + 0.15, lip - 0.007, h + 0.467, lead * 0.075, lean[4] * 0.87, 0.223 * lead, -0.057 * lead)
    // A broken rim can put the safe stance half a metre behind the lip.
    // Carry the extra travel through the knee plant and rise so it never
    // all lands in the 109 ms between gathering the feet and standing.
    const deep = max(0, end - lip - 0.29)
    hip(mount + 0.32, lip + 0.079 + 0.18 * deep, h + 0.509, lead * 0.065, lean[5], 0.156 * lead, -0.067 * lead)
    hip(mount + 0.456, lip + 0.121 + 0.46 * deep, h + 0.54, lead * 0.036, lean[6], 0.098 * lead)
    hip(mount + 0.565, end - 0.059 - 0.29 * deep, h + 0.63, lead * 0.021, lean[7] * 0.84, 0.064 * lead)
    hip(finish - 0.187, end - 0.027 - 0.04 * deep, h + 0.82, lead * 0.012, lean[8] * 0.79, 0.032 * lead)
  }
  hip(duration, end, h + 0.92)
  for (let i = 0; i < 2; i++) {
    const s = i ? 1 : -1,
      first = s === lead,
      arm = arms[i],
      leg = legs[i]
    reach(leg, 0, stance(s, 0, 0))
    reach(arm, 0, relaxed(s, 0, 0))
    if (approach > 0.15) {
      hold(leg, first ? 0.012 : entry * 0.34)
      reach(leg, entry * (first ? 0.37 : 0.69), [approach * 0.54, 0.175, s * 0.135, -0.16, 1])
      reach(leg, entry * (first ? 0.78 : 0.98), stance(s, approach, 0))
    }
    const stanceY = r.height(end + 0.017 - 0.036 * s, s * 0.123)
    const standing = stance(s, end, clamp(stanceY, h - 0.128, h + 0.128))
    if (step) {
      const at = (f) => entry + f * (duration - entry)
      hold(leg, at(first ? 0 : 0.38))
      reach(leg, at(first ? 0.24 : 0.65), [lip - 0.141, h + 0.164, s * 0.153, first ? 0.1 : -0.33, 1])
      reach(leg, at(first ? 0.435 : 0.89), standing)
      reach(arm, at(0.4), [
        lip + (first ? -0.38 : 0.178),
        0.96 + h * 0.43,
        s * 0.35,
        0.2,
        first ? 0.25 : 0.78,
      ])
      reach(arm, duration, relaxed(s, end, h))
    } else {
      const hand = shelf(s, first ? 0.19 : 0.303) || shelf(s, 0.15)
      if (!hand) return false
      if (tall) {
        const initial = entry + (first ? 0 : 0.14)
        let grip = contact(min(h - 0.12, first ? 1.532 : 1.41), s * 0.255, false, initial)
        if (!grip) return false
        // Lift the fingers clear of the face before turning the palm in.
        reach(arm, initial * 0.56, [
          min(approach + 0.12, grip[0] - 0.177),
          grip[1] - 0.228,
          s * 0.368,
          0.94,
          0.9,
        ])
        reach(arm, initial, grip)
        const brace = contact(first ? 0.401 : 0.183, s * 0.161, true)
        if (!brace) return false
        hold(leg, entry + (first ? 0.005 : 0.11))
        reach(leg, entry + (first ? 0.21 : 0.33), brace)
        for (let j = 1; j <= count; j++) {
          const y = mix(0.816, high, j / count)
          const t = entry + 0.235 + j * beat
          // Start reaching before the opposite foot leaves the wall.
          // Let the toes brush the surface as the new hand takes load.
          if ((j % 2 === 1) === first) {
            const shoulder = []
            sample(body, t - beat * 0.62, shoulder)
            const distance = hypot(hand[0] - shoulder[0] - 0.072, hand[1] - shoulder[1] - 0.505)
            const pt =
              y + 0.779 >= h - 0.084 && distance < 0.544
                ? hand
                : contact(min(y + 0.737, h - 0.19), s * 0.235, false, t - beat * 0.62)
            if (!pt) return false
            hold(arm, t - beat + 0.01)
            reach(arm, t - beat * 0.813, [
              min(grip[0], pt[0]) - 0.069,
              mix(grip[1], pt[1], 0.55),
              s * 0.451,
              0.83,
              1,
            ])
            reach(arm, t - beat * 0.62, pt)
            grip = pt
          } else {
            const pt = contact(y - 0.39, s * 0.142, true)
            if (!pt) return false
            const prev = leg.at(-1)
            hold(leg, t - beat * 0.805)
            for (const frame of [2, 4, 6, 8]) {
              const f = frame / 10
              const arc = sin(Math.PI * f)
              reach(leg, t - beat * 0.805 * (1 - f), [
                mix(prev[1], pt[0], f) - 0.093 * arc,
                mix(prev[2], pt[1], lift[frame][1]),
                s * (0.16 + 0.036 * arc),
                0.23 - 0.57 * arc,
                1,
              ])
            }
            reach(leg, t, pt)
          }
        }
        // Finish the last reach as the rising shoulder comes within arm length.
        // Leave the full palm planted through the weight transfer.
        const up = grip === hand ? grab : press - (first ? 0.19 : 0.138)
        if (grip !== hand) {
          const last = arm.at(-1)[0]
          const begin = max(last + 0.001, up - 0.355)
          hold(arm, begin)
          reach(arm, mix(begin, up, 0.446), [
            min(hand[0] - 0.18, grip[0] - 0.032),
            hand[1] - 0.036,
            s * 0.244,
            0.864,
            1,
          ])
        }
        reach(arm, up, hand)
      } else {
        const at = grab - (first ? 0.068 : 0)
        reach(arm, at * 0.48, [
          min(hand[0] - 0.125, approach + 0.195),
          max(0.878, h - 0.218),
          s * 0.329,
          0.71,
          0.66,
        ])
        reach(arm, at, hand)
        if (h > 1.09 && first) {
          const pt = contact(h - 1.027, s * 0.168, true)
          if (pt) {
            hold(leg, grab - 0.143)
            reach(leg, grab + 0.128, pt)
          }
        }
      }
      // Walk the near hand along the shelf while the other supports
      // the body. Replant before the knee lands, then release in order.
      if (first) {
        const brace = replant(s, hand)
        hold(arm, press + 0.143)
        reach(arm, press + 0.268, [mix(hand[0], brace[0], 0.47), h + 0.184, s * 0.408, 0.217, 1])
        reach(arm, press + 0.415, brace)
        hold(arm, mount + 0.056)
      } else {
        hold(arm, mount - 0.129)
      }
      reach(arm, mount + (first ? 0.285 : 0.176), [
        end + (first ? 0.367 : 0.227),
        h + (first ? 0.415 : 0.324),
        s * (first ? 0.456 : 0.396),
        0.11,
        0.84,
      ])
      reach(arm, mount + (first ? 0.54 : 0.421), [end + 0.297, h + 0.606, s * 0.357, 0.19, 0.55])
      reach(arm, finish, relaxed(s, end, h))
      if (first && tall) {
        // Take a final short step before driving up. The last alternating
        // stance can leave this foot too low to reach the rim smoothly.
        const last = leg.at(-1)
        const stepUp = contact(h - 0.987, s * 0.155, true)
        if (stepUp && last[2] < stepUp[1] - 0.093) {
          const begin = max(last[0] + 0.005, grab - 0.23)
          hold(leg, begin)
          reach(leg, mix(begin, grab + 0.125, 0.53), [
            min(last[1], stepUp[0]) - 0.067,
            mix(last[2], stepUp[1], 0.5),
            s * 0.17,
            -0.21,
            1,
          ])
          reach(leg, grab + 0.125, stepUp)
        }
      }
      // Raise the pushing foot before it runs out of reach.
      if (!first && h > 1.06) {
        const last = leg.at(-1)
        const push = contact(h - 0.659, s * 0.152, true)
        if (push && last[2] < push[1] - 0.11) {
          const begin = max(last[0] + 0.005, press - 0.308)
          hold(leg, begin)
          reach(leg, mix(begin, press + 0.122, 0.54), [
            min(last[1], push[0]) - 0.095,
            mix(last[2], push[1], 0.46),
            s * 0.168,
            -0.19,
            1,
          ])
          reach(leg, press + 0.122, push)
        }
      }
      // Draw the free heel back and fold the knee toward the chest.
      // Keep the pushing leg long until the new knee clears the edge.
      const up = first ? press - 0.068 : press + 0.19
      const wide = s * (first ? 0.182 : 0.151)
      const pass = min(lip - 0.276, r.face(h - 0.36, wide) - 0.197, r.face(h - 0.116, wide) - 0.196)
      const last = leg.at(-1)
      hold(leg, max(last[0] + 0.01, up))
      if (first) {
        reach(leg, press + 0.163, [min(last[1] - 0.176, pass - 0.203), h - 0.522, wide, -0.66, 1])
        reach(leg, press + 0.31, [pass - 0.138, h - 0.227, wide, -1, 1])
        reach(leg, press + 0.46, [lip - 0.367, h + 0.062, wide, -0.981, 1])
        reach(leg, mount + 0.078, [lip - 0.243, h + 0.147, wide, -0.741, 1])
        reach(leg, mount + 0.256, [end - 0.091, h + 0.138, s * 0.17, -0.117, 1])
        reach(leg, mount + 0.354, standing)
      } else {
        reach(leg, mount - 0.042, [pass - 0.136, h - 0.33, wide, -0.794, 1])
        reach(leg, mount + 0.131, [lip - 0.31, h - 0.018, wide, -1.037, 1])
        reach(leg, mount + 0.287, [lip - 0.118, h + 0.167, wide, -0.525, 1])
        reach(leg, mount + 0.472, standing)
      }
      if (first) reach(leg, finish, standing)
    }
  }
  const tracks = [body, ...arms, ...legs]
  r.tracks = tracks
  r.clipTime = 0
  r.points = tracks.map((keys) => keys[0].slice(1))
  r.body = r.points[0]
  r.duration = settle + planted + (free + extra) * pace
  r.time = 0
  r.press = step ? r.duration * 0.52 : settle + 0.15 + (press - settle - 0.15) * pace
  r.sample = (t) => {
    // Keep r.time, press and duration in seconds. Every limb samples the
    // same clip instant in both directions, including during a retreat.
    const atGrip = t - r.press + 0.15
    const moving =
      (settle ? ramp(t - settle) : t) - (planted ? ramp(atGrip) - ramp(atGrip - planted) : 0)
    const clip = t + moving * (1 / pace - 1)
    const pose = clip - extra * clamp((clip - press - 0.19) / (0.165 + extra))
    // The knee and elbow guides use clip time relative to the press.
    r.poseTime = r.press + (pose - press)
    r.clipTime = pose
    tracks.forEach((track, i) => sample(track, pose, r.points[i]))
  }
  return true
}

// A brief load against the obstacle distinguishes a forward push from
// brushing past it. Keep a failed search until the player moves, turns
// or releases the stick. No scene-wide probes during ordinary walking.
export function autoClimb(p, forward, side, x0, z0, dt) {
  if (p.airborne || p.launchIn || p.swimming || p.throwTime <= 0.38 || forward <= 0.05) {
    p.autoGrip = null
    return false
  }
  const floor = p.support || p.departed
  if (floor?.cascade && p.vx >= 0.05 && p.vx >= abs(p.vz)) {
    const heading = Math.atan2(-p.vx, -p.vz)
    for (const r of shelfRoutes(p, floor, heading)) if (mount(p, r)) return true
  }

  const rock = p.blockedRock
  if (
    !rock || rock.stem || rock.cascade || forward < 0.12 || abs(side) > forward || p.landedAgo < 0.16 ||
    hypot(p.x - x0, p.z - z0) > dt * 0.58 * hypot(p.vx, p.vz)
  ) {
    p.autoGrip = null
    return false
  }
  const heading = p.yaw + Math.atan2(-side, forward)
  let grip = p.autoGrip
  if (
    !grip || grip.rock !== rock || cos(grip.heading - heading) < 0.99 ||
    hypot(p.x - grip.x, p.z - grip.z) > 0.12
  ) {
    grip = p.autoGrip = { rock, heading, x: p.x, z: p.z, hold: 0 }
  }
  if (grip.rejected) return false
  grip.hold += dt
  if (grip.hold < 0.075) return false
  for (const r of shelfRoutes(p, rock, heading)) if (mount(p, r)) return true
  grip.rejected = true
  return false
}

export function startClimb(p) {
  const floor = p.support || (p.departed?.cascade && p.departed)
  for (const r of shelfRoutes(p, floor)) if (mount(p, r)) return true
  const r = findRoute(p)
  if (!r) return false
  // Leave space to jump between rocks. A close wall or a deliberate
  // standing mount still uses the normal hands-and-feet approach.
  if (p.support && (r.rise < 0.55 || (r.front > 0.43 && hypot(p.vx, p.vz) > 0.4))) return false
  return mount(p, r)
}

// A single probe just ahead of the body, within arm's reach. Only
// attempt an expensive route search if the ballistic arc will fall short.
export function catchRock(p, feet) {
  const speed = hypot(p.vx, p.vz)
  if (speed < 0.42 || p.vy < -5.4) return false
  const reach = 0.42
  const dx = p.vx / speed,
    dz = p.vz / speed
  if (-dx * sin(p.heading) - dz * cos(p.heading) < 0.5) return false
  const x = p.x + dx * reach,
    z = p.z + dz * reach
  const t = min(reach / speed, max(0, p.vy / 9.81))
  const clearance = feet + t * (p.vy - 4.905 * t)
  for (const rock of nearby(p.colliders, x, z)) {
    if (!rock.shape || rock === p.support || rock === p.jumpSource || p.missedGrips.has(rock)) continue
    if (rock.top <= clearance + 0.045 || rock.shape.height(x, z) <= clearance + 0.045) continue
    const r = findRoute(p, rock, feet, Math.atan2(-dx, -dz))
    if (r && r.front <= 0.58 && r.lip <= 1.02) {
      r.catchDuration = r.kind === 'step' ? 0.148 : 0.198
      r.arrival = p.vy
      r.releaseLift = p.lift
      if (mount(p, r)) return true
    }
    // Overlapping, ungrippable rocks cost at most one search each per leap.
    p.missedGrips.add(rock)
  }
  return false
}

function mount(p, r) {
  if (!path(r)) return false
  if (!r.catchDuration) {
    if (!clearAscent(r, p.colliders)) return false
    r.walkBlend = 0.12
    r.age = 0
  }
  p.autoGrip = p.footAim = null
  r.heading = p.heading
  r.startY = p.y
  p.climb = r
  p.airborne = false
  p.jumpSource = null
  p.lift = p.vy = p.landing = p.launchIn = p.pushTime = 0
  p.plants = [null, null]
  return true
}

// Advance on the simulation substeps. Reverse before the press to back
// down a tall face. The pivot travels in the sampled wall frame even when
// the third-person camera orbits.
export function advanceClimb(p, dt, forward, level) {
  const r = p.climb
  if (r.walkBlend) r.age += dt
  if (r.time < r.press && forward < -0.48) r.reverse = true
  r.time = clamp(r.time + dt * (r.reverse ? -1 : 1), 0, r.duration)
  r.sample(r.time)
  const [d, y, x, lean] = r.body
  const [X, Z] = locate(r, d, x)
  const align = smooth(0, 0.186, r.time)
  p.heading = r.heading + Math.atan2(sin(r.aim - r.heading), cos(r.aim - r.heading)) * align
  p.distance += hypot(X - p.x, Z - p.z)
  p.x = X
  p.z = Z
  p.waterY = level
  p.depth = max(0, level - r.base - max(0, y - 0.92))
  p.y = mix(r.startY, r.base + y + 0.7 * cos(lean * 0.88), align)
  p.vx = p.vz = p.vy = 0
  p.stride *= Math.exp(-18 * dt)
  p.running *= Math.exp(-14 * dt)
  p.swimBlend *= Math.exp(-17 * dt)
  // An immediate change of mind still needs to unload the incoming
  // stride before returning to a neutral stance.
  if (r.time === r.duration || (r.reverse && r.time === 0 && (!r.walkBlend || r.age >= r.walkBlend))) {
    if (!r.reverse) {
      p.support = r.rock
      p.supportY = r.base + r.rise
      p.departed = null
    } else if (r.catchDuration) {
      // Releasing a mid-air grip cannot leave a character standing in
      // empty space. Return to the catch height and fall under gravity.
      p.lift = r.releaseLift
      p.airborne = true
      p.launchSpeed = 0
      p.vy = -0.45
      if (!p.support) p.departed = r.rock
    }
    p.climb = null
    p.gaitDistance = p.step * 0.75 + 0.35
    p.landedAgo = 1
    p.stride = p.running = 0
  }
}
