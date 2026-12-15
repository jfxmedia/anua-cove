import { clamp, smooth } from './coast.js'
import { findRoute, locate } from './climb-route.js'

const { sin, cos, min, max, abs, hypot } = Math
const mix = (a, b, f) => a + (b - a) * f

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
        best = [f - (foot ? 0.18 : 0.061), y + offset, x, foot ? 0.23 : 1, 1]
        score = cost
      }
    }
    return best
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
  const approach = max(0, front - 0.36)
  const entry = (step ? 0.14 : tall ? 0.31 : 0.224) + max(0, approach) * 0.44
  hip(0, 0, 0.92)
  // The scan may bell out above its base. Leave room for the head
  // before the climber commits weight to the first pair of holds.
  const clearance = (y) =>
    min(r.face(y) - 0.301, r.face(y + 0.415) - 0.253, r.face(y + 0.653) - 0.249, lip - 0.18)
  hip(
    entry,
    tall ? min(approach - 0.035, clearance(0.795)) : approach - 0.035,
    0.795,
    -0.052 * lead,
    tall ? 0.188 : 0.33,
    0.08 * lead,
  )
  const high = max(0.83, h - 0.78)
  const count = tall ? Math.ceil((high - 0.78) / 0.31) : 0
  const beat = 0.475
  const grab = entry + (tall ? 0.37 : 0.263) + beat * count
  const press = grab + 0.285 + 0.132 * hypot(lip - front, 0.4)
  const mount = press + 0.432,
    finish = mount + 0.658
  const duration = step ? entry + 0.5 + 0.42 * h : finish
  // Settle into the wall and alternate weight between feet. The chest is
  // near the surface while the loaded hip turns in under the reaching arm.
  if (tall) {
    for (let i = 0; i <= count; i++) {
      const y = mix(0.816, high, i / count)
      const dir = lead * (i % 2 ? -1 : 1)
      const d = clearance(y)
      if (!Number.isFinite(d) || d < -0.58) return false
      hip(entry + 0.235 + i * beat, d, y, dir * 0.049, 0.128, -dir * 0.23, dir * 0.082)
    }
  }
  if (step) {
    const at = (f) => entry + (duration - entry) * f
    hip(at(0.31), max(approach, lip - 0.235), 0.83 + 0.16 * h, -lead * 0.056, 0.41, 0.16 * lead)
    hip(at(0.61), lip + 0.015, 0.8 + 0.69 * h, lead * 0.053, 0.32, -0.09 * lead)
    hip(at(0.86), end - 0.04, h + 0.886, lead * 0.034, 0.16)
  } else {
    // Draw the waist up against the face, get the shoulders ahead of the
    // fingers, then press down. A high outside knee replaces the near palm.
    const loadY = max(0.68, h - 0.705)
    const close = tall ? body.at(-1)[1] : max(approach - 0.2, min(front - 0.28, lip - 0.295))
    hip(grab, close, loadY, -lead * 0.028, h < 1.1 ? 0.68 : 0.232, 0.095 * lead)
    const waist = max(0.71, h - 0.285)
    hip(
      press,
      min(lip - 0.288, r.face(waist) - 0.242),
      waist,
      -lead * 0.066,
      h < 1.1 ? 0.825 : 0.51,
      -0.16 * lead,
      0.055 * lead,
    )
    hip(
      press + 0.19,
      min(lip - 0.206, r.face(h - 0.098) - 0.22),
      max(0.749, h + 0.04),
      -lead * 0.045,
      0.928,
      -0.21 * lead,
      0.11 * lead,
    )
    hip(mount, lip - 0.06, h + 0.312, 0.018 * lead, 1.206, 0.134 * lead, 0.12 * lead)
    hip(mount + 0.225, lip + 0.099, h + 0.518, 0.095 * lead, 0.923, 0.204 * lead, -0.061 * lead)
    hip(finish - 0.177, end - 0.061, h + 0.788, 0.056 * lead, 0.385, 0.072 * lead)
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
        const brace = contact(first ? 0.371 : 0.199, s * 0.215, true)
        if (!brace) return false
        hold(leg, entry + (first ? 0.005 : 0.11))
        reach(leg, entry + (first ? 0.21 : 0.33), brace)
        for (let j = 1; j <= count; j++) {
          const y = mix(0.816, high, j / count)
          const t = entry + 0.235 + j * beat
          // Move one hand and the opposite foot at different times.
          // Keep three points loaded while changing a grip.
          if ((j % 2 === 1) === first) {
            const shoulder = []
            sample(body, t - beat * 0.47, shoulder)
            const distance = hypot(hand[0] - shoulder[0] - 0.072, hand[1] - shoulder[1] - 0.505)
            const pt =
              y + 0.779 >= h - 0.084 && distance < 0.544
                ? hand
                : contact(min(y + 0.737, h - 0.19), s * 0.235, false, t - beat * 0.47)
            if (!pt) return false
            hold(arm, t - beat + 0.01)
            reach(arm, t - beat * 0.71, [
              min(grip[0], pt[0]) - 0.069,
              mix(grip[1], pt[1], 0.55),
              s * 0.451,
              0.83,
              1,
            ])
            reach(arm, t - beat * 0.47, pt)
            grip = pt
          } else {
            const pt = contact(y - 0.287, s * 0.228, true)
            if (!pt) return false
            hold(leg, t - beat * 0.54)
            reach(leg, t - beat * 0.275, [pt[0] - 0.094, pt[1] - 0.253, s * 0.315, -0.23, 1])
            reach(leg, t, pt)
          }
        }
        const up = grip === hand ? grab : grab + (first ? 0.098 : 0.151)
        if (grip !== hand) {
          const last = arm.at(-1)[0]
          const begin = max(last + 0.001, up - 0.266)
          hold(arm, begin)
          reach(arm, mix(begin, up, 0.56), [
            min(hand[0] - 0.18, grip[0] - 0.068),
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
        if (h > 1.09) {
          const pt = contact(h - 0.87, s * 0.21, true)
          if (pt) {
            hold(leg, grab - (first ? 0.213 : 0.01))
            reach(leg, grab + (first ? 0.036 : 0.205), pt)
          }
        }
      }
      // Keep both palms stationary through the initial press. Move the
      // inside hand away just before the knee comes up outside the elbow.
      hold(arm, first ? press + 0.067 : mount - 0.086)
      reach(arm, first ? mount - 0.09 : mount + 0.139, [
        hand[0] + (first ? 0.372 : 0.116),
        h + (first ? 0.49 : 0.187),
        s * (first ? 0.526 : 0.368),
        0.1,
        first ? 1 : 0.81,
      ])
      if (first) reach(arm, mount + 0.284, [end + 0.321, h + 0.619, s * 0.57, 0.15, 0.96])
      reach(arm, mount + (first ? 0.471 : 0.309), [end + 0.289, h + 0.55, s * 0.382, 0.2, 0.536])
      reach(arm, finish, relaxed(s, end, h))
      // Replant the trailing shoe partway through the press so the
      // hips can rise without stretching the support leg past full reach.
      if (!first && h > 0.99) {
        const last = leg.at(-1)
        const push = contact(h - 0.487, s * 0.191, true)
        if (push && last[2] < push[1] - 0.11) {
          hold(leg, max(last[0] + 0.01, press - 0.256))
          reach(leg, press + 0.012, push)
        }
      }
      if (first && tall && leg.at(-1)[2] < h - 1.02) {
        const highStep = contact(h - 0.773, s * 0.234, true)
        if (highStep) {
          hold(leg, max(leg.at(-1)[0] + 0.015, grab - 0.205))
          reach(leg, grab + 0.101, highStep)
        }
      }
      const up = first ? press + 0.041 : mount + 0.035
      hold(leg, up)
      const wide = s * (first ? 0.456 : 0.212)
      const pass = min(lip - 0.238, r.face(h - 0.29, wide) - 0.2, r.face(h - 0.134, wide) - 0.185)
      reach(leg, up + 0.158, [pass, h - 0.288, wide, -0.24, 1])
      reach(leg, up + 0.301, [lip - 0.062, h + 0.129, wide, -0.14, 1])
      reach(leg, up + 0.442, first ? [end - 0.048, h + 0.081, s * 0.201, 0.03, 1] : standing)
      if (first) reach(leg, finish, standing)
    }
  }
  const tracks = [body, ...arms, ...legs]
  r.points = tracks.map((keys) => keys[0].slice(1))
  r.body = r.points[0]
  r.duration = duration
  r.time = 0
  r.press = step ? duration * 0.52 : press
  r.sample = (t) => tracks.forEach((track, i) => sample(track, t, r.points[i]))
  return true
}

export function startClimb(p) {
  const r = findRoute(p)
  if (!r || !path(r)) return false
  r.heading = p.heading
  r.startY = p.y
  p.climb = r
  p.airborne = false
  p.lift = p.vy = p.landing = p.launchIn = p.pushTime = 0
  p.plants = [null, null]
  return true
}

// Advance on the simulation substeps. Reverse before the press to back
// down a tall face. The pivot travels in the sampled wall frame even when
// the third-person camera orbits.
export function advanceClimb(p, dt, forward, level) {
  const r = p.climb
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
  if (r.time === r.duration || (r.reverse && r.time === 0)) {
    if (!r.reverse) {
      p.support = r.rock
      p.supportY = r.base + r.rise
      p.departed = null
    }
    p.climb = null
    p.gaitDistance = p.step * 0.75 + 0.35
    p.landedAgo = 1
    p.stride = p.running = 0
  }
}
