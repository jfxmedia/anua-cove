import { tryVault } from './vault.js'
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

function path(r, momentum) {
  const { rise: h, side: lead, end, lip, front } = r
  const step = r.kind === 'step'
  const tall = r.kind === 'wall'
  const arms = [[], []],
    legs = [[], []]
  const body = []
  // Pelvis position, trunk lean, axial rotation and side bend.
  // Hinge forward as the hips rise to keep the loaded shoulder low.
  function hip(t, d, y, x = 0, lean = 0.08, twist = 0, bank = 0, boost = 0) {
    body.push([t, d, y + boost, x, lean + 2.4 * boost, twist, bank])
  }
  // An arm's last two channels are palm load and the sampled cross
  // slope; free reaches keep the previous orientation and interpolate
  // into a flat planted palm before the shoulder takes the weight.
  const reach = (keys, t, point) => {
    if (arms.includes(keys)) keys.push([t, ...point.slice(0, 5), point[5] ?? 0, point[6] ?? 0])
    else keys.push([t, ...point])
  }
  const hold = (keys, t) => keys.push([t, ...keys.at(-1).slice(1)])
  const stagger = (s) => 0.017 - 0.036 * s
  const stance = (s, d, y) => [d + stagger(s), y + 0.073, 0.123 * s, 0, 1]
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
  function palmSlope(d, x) {
    if (r.catchDuration || r.cascade || tall || step) return 0
    // Fit the sideways palm angle once, when selecting the contact.
    const a = r.height(d + 0.055, x - 0.04),
      b = r.height(d + 0.055, x + 0.04)
    const rise = b - a
    return Number.isFinite(rise) && abs(rise) < 0.12 ? clamp(Math.atan2(rise, 0.08), -0.55, 0.55) : 0
  }
  // Look toward the far side first so the palm can take body weight
  // as the shoulders move over the ledge. Keep the target on the scan.
  function replant(s, hand) {
    // Score both ends of the shoulder sweep in the ledge frame. Leave
    // a shoe width around the arriving foot, even on a broken corner.
    const ankle = end + 0.017 - 0.036 * s
    let best = hand, error = Infinity
    for (const [d, x] of [
      [lip + 0.399, 0.354],
      [lip + 0.38, 0.28],
      [lip + 0.44, 0.245],
      [lip + 0.49, 0.315],
      [lip + 0.29, 0.278],
      [end + 0.111, 0.316],
      [end + 0.066, 0.258],
      [lip + 0.30, -0.01],
      [lip + 0.39, -0.01],
      [lip + 0.21, -0.01],
    ]) {
      const top = r.height(d, s * x)
      if (abs(top - h) > 0.15) continue
      if (hypot(ankle - d, x - 0.123) < 0.13 || hypot(ankle + 0.15 - d, x - 0.123) < 0.13) continue
      const reach = max(
        hypot(d - lip - 0.185, x - 0.178, h + 0.423 - top),
        hypot(d - lip - 0.419, x - 0.242, h + 0.519 - top),
      )
      const cost = reach + (x < 0.2 ? 0.015 : 0)
      if (cost < error) {
        best = [d, top + 0.067, s * x, 0.139, 1, 1, palmSlope(d, s * x)]
        error = cost
      }
      if (error < 0.523) break
    }
    // Let the clavicle roll forward when the wrist would be at full
    // extension. Neither bone in the arm stretches to satisfy a hold.
    r.shoulderRoll = clamp((error - 0.475) * 5.4, 0, 0.59)
    return best
  }
  const shelf = (s, x, offsets = [0.03, 0.08, 0.135, 0.19, 0.24]) => {
    for (const u of offsets) {
      const d = lip + u
      const y = r.height(d, s * x)
      if (abs(y - h) < 0.19) {
        // Pitch the fingers along the next palm length of stone.
        const rise = clamp(r.height(d + 0.135, s * x) - y, 0, 0.125)
        return [d - 0.031, y + 0.063 + 0.23 * rise, s * x, 0.137 + 4.86 * rise, 1, 1, palmSlope(d - 0.031, s * x)]
      }
    }
    return null
  }
  const approach = max(0, front - (step ? 0.36 : 0.452))
  // A jumper is already driving into the face.
  const entry = r.catchDuration
    ? r.catchDuration * (tall ? 0.88 : 0.58)
    : (step ? 0.112 : tall ? 0.312 : 0.177 + 0.053 * smooth(1.1, 1.65, h)) + approach * 0.38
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
  const count = tall ? Math.ceil((high - 0.816) / 0.28) : 0
  // A short scramble does not need the long reach and preload of a
  // chest-high shelf. On walls let each crossing cover up to 28 cm.
  const low = 1 - smooth(0.68, 1.35, h)
  const beat = 0.55
  const grab = entry + (tall ? 0.3 : r.catchDuration ? 0.132 : 0.21 - 0.08 * low) + beat * count
  const press = grab + 0.236 - 0.061 * low + 0.132 * hypot(lip - front, 0.4)
  const mount = press + 0.55,
    finish = mount + 0.92
  const duration = step ? entry + 0.436 + 0.38 * h : finish
  // The contact keys use the source clip clock. Speed up travel between
  // holds but reserve the whole jump blend and the loaded two-hand press.
  const settle = r.catchDuration || 0
  const planted = step ? 0 : 0.24
  const free = duration - settle - planted
  // Preserve the slower airborne catch, short waterfall treads and
  // deeper shelves. Accelerate only unloaded travel on a clear face.
  let pace
  if (r.catchDuration) pace = 1 - ((step ? 0.1 : 0.165) * duration) / free
  else if (r.cascade) pace = 0.79
  else if (step) pace = 0.84 - 0.104 * momentum
  else pace = max(0.68 - 0.12 * low - 0.082 * momentum, 0.78 * smooth(0.31, 0.52, end - lip))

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
          // Keep moving through the change of stance instead of pausing
          // between every two supports on a long vertical climb.
          const f = mix(lift[frame][0], frame / 10, 0.43)
          const shift = dir * (2 * f - 1)
          hip(
            t - beat + beat * 0.955 * (frame / 10),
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
  // The trailing knee passes the high side of a slanted rim. Measure
  // that shoulder once, then tuck the heel and lift the pelvis over it.
  let hump = 0
  if (!step) {
    for (const u of [-0.19, -0.09, 0, 0.11, 0.2]) {
      hump = max(hump, min(0.19, r.height(lip + u, -lead * 0.151) - h))
    }
  }
  const tuck = smooth(0.04, 0.12, hump)
  r.tuck = tuck
  const room = 0.051 + 0.31 * hump
  if (step) {
    const at = (f) => entry + (duration - entry) * f
    hip(at(0.31), max(approach, lip - 0.235), 0.83 + 0.16 * h, -lead * 0.056, 0.41, 0.16 * lead)
    hip(at(0.61), lip + 0.015 + 0.46 * max(0, end - lip - 0.27), 0.8 + 0.69 * h, lead * 0.053, 0.32, -0.09 * lead)
    hip(at(0.86), end - 0.04, h + 0.886, lead * 0.034, 0.16)
  } else {
    // Re-time the kneel, gather and stand from the reverse ledge
    // transfer. A low lip needs a deeper initial hinge at the waist.
    const loadY = max(0.72 + 0.062 * low, h - 0.705)
    const close = tall
      ? body.at(-1)[1]
      : max(approach - 0.23, min(front - 0.432, lip - 0.457, setback(loadY)))
    hip(grab, close, loadY, -lead * 0.055, 0.345 + 0.4 * low, 0.14 * lead, -0.036 * lead)
    const waist = max(0.802, h - 0.24)
    const support = (y) => r.face(y, -lead * 0.22)
    const pull = min(lip - 0.438, r.face(waist) - 0.428, support(waist - 0.16) - 0.427)
    // Leave time for the reach when a projection forces the hips
    // back or a broken lip needs a longer traverse at waist height.
    const push = min(lip - 0.405, r.face(h - 0.12) - 0.411, support(h - 0.214) - 0.413)
    if (!r.catchDuration) {
      pace = max(pace, min(1, abs(pull - close) / (3 * (press - grab))), min(1, abs(push - pull) / (3 * 0.19)))
    }
    const leanIn = smooth(0.49, 0.79, lip - pull)
    hip(press, pull, waist, -lead * 0.063, lean[0] + 0.39 * low + 0.24 * leanIn, -0.16 * lead, 0.076 * lead)
    hip(
      press + 0.19,
      push,
      max(waist + 0.042, h + 0.066),
      -lead * 0.039,
      lean[1],
      -0.15 * lead,
      0.105 * lead,
    )
    hip(press + 0.355, lip - 0.304, h + 0.29, -lead * 0.01, lean[2], -0.047 * lead, 0.116 * lead, room * 0.4)
    // Keep the loaded shoulder low until the leading heel lands. One
    // palm takes the weight as the pelvis rolls across to that knee.
    hip(mount, lip - 0.114, h + 0.367, lead * 0.039, lean[3], 0.158 * lead, 0.093 * lead, room * 0.95)
    hip(mount + 0.15, lip - 0.014, h + 0.401, lead * 0.082, lean[4] * 1.06, 0.246 * lead, -0.026 * lead, room)
    // A broken rim can put the safe stance half a metre behind the lip.
    // Carry the extra travel through the knee plant and rise so it never
    // all lands in the 109 ms between gathering the feet and standing.
    const deep = max(0, end - lip - 0.29)
    hip(mount + 0.32, lip + 0.079 + 0.18 * deep, h + 0.493, lead * 0.077, lean[5], 0.156 * lead, -0.067 * lead, room * 0.62)
    hip(mount + 0.456, lip + 0.121 + 0.46 * deep, h + 0.588, lead * 0.051, lean[6], 0.098 * lead, 0, room * 0.25)
    hip(mount + 0.565, end - 0.059 - 0.29 * deep, h + 0.678, lead * 0.029, lean[7] * 0.75, 0.064 * lead, 0, room * 0.06)
    hip(finish - 0.187, end - 0.027 - 0.04 * deep, h + 0.82, lead * 0.012, lean[8] * 0.79, 0.032 * lead)
  }
  hip(duration, end, h + 0.92)
  for (let i = 0; i < 2; i++) {
    const s = i ? 1 : -1,
      first = s === lead,
      arm = arms[i],
      leg = legs[i]
    // The bottom of a scanned boulder can jut out past the knee-high
    // face. Brace each shoe behind its own obstacle. About twice the
    // retreat is needed at the foot for the knee halfway up the leg.
    const near = min(r.face(0.48, s * 0.18), r.face(0.62, s * 0.24))
    const braced = !r.catchDuration && !r.cascade
    let back = clamp(0.23 - near, 0, 0.16)
    if (braced) {
      const sole = min(r.face(0.045, s * 0.123), r.face(0.115, s * 0.123))
      const knee = min(near, r.face(0.4, s * 0.175))
      // On a flared lip the bent knee can sit behind the base of
      // the rock. Keep the extra heel clearance as the hips lower.
      const retreat = 0.28 + 0.17 * smooth(0.04, -0.07, knee)
      back = max(clamp(2 * (0.26 - knee), 0, retreat), clamp(0.218 + stagger(s) - sole, 0, 0.315))
    }
    reach(leg, 0, stance(s, -back, 0))
    reach(arm, 0, relaxed(s, 0, 0))
    if (approach > 0.15) {
      hold(leg, first ? 0.012 : entry * 0.34)
      reach(leg, entry * (first ? 0.37 : 0.69), [approach * 0.54, 0.175, s * 0.135, -0.16, 1])
      reach(leg, entry * (first ? 0.78 : 0.98), stance(s, approach, 0))
    }
    const stanceY = clamp(r.height(end + stagger(s), s * 0.123), h - 0.128, h + 0.128)
    const standing = stance(s, end, stanceY)
    const toe = r.height(standing[0] + 0.147, s * 0.123)
    standing[3] = clamp((toe - stanceY) / 0.15, 0, 0.46)
    // When the grade exceeds the ankle's pitch limit, let the ball
    // of the foot carry the load instead of burying it in the ridge.
    if (braced && standing[3] === 0.46)
      standing[1] += clamp(toe - stanceY - 0.15 * sin(standing[3]), 0, 0.112)
    if (step) {
      const at = (f) => entry + f * (duration - entry)
      // Ease the bracing heel up with the hip drive. Let the free
      // shoe sweep for the rest of the step instead of racing to the
      // idle key while the gait solver is already taking its weight.
      hold(leg, at(first ? 0 : braced ? 0.34 : 0.38))
      // Lift past the projecting face before advancing over the tread.
      const liftAt = braced ? clamp(r.face(h * 0.5, s * 0.14) - 0.174, lip - 0.292, lip - 0.141) : lip - 0.141
      reach(leg, at(first ? 0.24 : 0.65), [liftAt, h + 0.164, s * 0.153, first ? 0.1 : -0.33, 1])
      reach(leg, at(first ? 0.435 : braced ? 1 : 0.89), standing)
      reach(arm, at(0.4), [
        lip + (first ? -0.38 : 0.178),
        0.96 + h * 0.43,
        s * 0.35,
        0.2,
        first ? 0.25 : 0.78,
      ])
      reach(arm, duration, relaxed(s, end, h))
    } else {
      let hand = shelf(s, first ? 0.19 : 0.303) || shelf(s, 0.15)
      // At an eroded corner, bring the hand nearer the centre instead
      // of reaching over the missing stone and dragging the wrist.
      if (hand && hand[0] > lip + 0.075) {
        for (const width of [0.113, 0.062]) {
          const inset = shelf(s, width)
          if (inset && inset[0] < hand[0] - 0.03) hand = inset
        }
      }
      // A projecting corner can fill the entire path to the outer
      // grip. Reach up from outside and hook the nearer edge instead.
      const overhang = !first && !tall ? smooth(0.125, 0.46, lip - r.face(h - 0.1, s * 0.303)) : 0
      if (overhang) {
        r.overhang = overhang
        const f = r.face(h - 0.08, s * 0.163)
        if (f < lip - 0.1) {
          const d = max(f - lip + 0.07, -0.28)
          hand = shelf(s, 0.163, [d, d + 0.055]) || hand
        }
      }
      if (!hand) return false
      let toeOff = first ? press - 0.068 : press + 0.19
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
          min(hand[0] - 0.125, approach + 0.195) - 0.24 * overhang,
          max(0.878, h - 0.218) + 0.29 * overhang,
          s * (0.329 - 0.145 * overhang),
          0.71,
          0.66 + 0.34 * overhang,
        ])
        reach(arm, at, hand)
        if (h > 1.09 && first) {
          const braceY = h - 1.027
          const pt = contact(braceY, s * 0.168, true)
          if (pt) {
            hold(leg, grab - 0.143)
            reach(leg, grab + 0.128, pt)
          } else if (braced) {
            // Without this foothold the heel can have twice as far to
            // rise. Keep the usual 56 cm per 180 ms of clip time, but
            // wait for both hands before drawing the heel off the floor.
            const extraRise = max(0, braceY - leg.at(-1)[2])
            toeOff = max(grab, toeOff - extraRise * 0.18 / 0.56)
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
        hold(arm, mount + 0.193)
      } else {
        hold(arm, mount - 0.105)
      }
      reach(arm, mount + (first ? 0.411 : 0.176), [
        end + (first ? 0.367 : 0.227),
        h + (first ? 0.415 : 0.324),
        s * (first ? 0.456 : 0.396),
        0.11,
        0.84,
      ])
      reach(arm, mount + (first ? 0.624 : 0.421), [end + 0.297, h + 0.606, s * 0.357, 0.19, 0.55])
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
      const wide = s * (first ? 0.182 : 0.151)
      const pass = min(lip - 0.276, r.face(h - 0.36, wide) - 0.197, r.face(h - 0.116, wide) - 0.196)
      const last = leg.at(-1)
      hold(leg, max(last[0] + 0.01, toeOff))
      if (first) {
        reach(leg, press + 0.112, [min(last[1] - 0.102, pass - 0.135), h - 0.467, wide, -0.58, 1])
        reach(leg, press + 0.246, [pass - 0.075, h - 0.175, wide, -0.86, 1])
        reach(leg, press + 0.37, [lip - 0.245, h + 0.105, wide, -0.76, 1])
        reach(leg, mount - 0.057, [lip - 0.095, h + 0.165, wide, -0.385, 1])
        // Clear that same tread on the way to the plant.
        const above = braced ? max(h + 0.128, standing[1] + 0.046) : h + 0.128
        reach(leg, mount + 0.068, [end - 0.091, above, s * 0.17, -0.076, 1])
        reach(leg, mount + 0.165, standing)
      } else {
        reach(leg, mount - 0.042, [pass - 0.136, h - 0.33 + 0.22 * tuck, wide, -0.794 + 0.24 * tuck, 1])
        reach(leg, mount + 0.131 - 0.026 * tuck, [lip - 0.34, h - 0.018 + 0.143 * tuck + hump, wide, -1.037 + 1.07 * tuck, 1])
        reach(leg, mount + 0.287, [lip - 0.095, h + 0.167 + 0.7 * hump, wide, -0.525 + 0.51 * tuck, 1])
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
  // An outcrop may make a single sideways or forward move much
  // longer. Retime only that span, not the entire climb. Target 3 m/s
  // mean to leave room for the cubic's eased approach (15 cm/frame
  // at 30 Hz for a zero-slope cubic). Keep the press itself untouched.
  const delays = []
  let extra = 0
  for (let i = 1; i < body.length; i++) {
    const [t, d, , x] = body[i]
    const [prev, from, , side] = body[i - 1]
    if (prev < (step ? settle : press + 0.19)) continue
    const padding = hypot(d - from, x - side) / (3 * pace) - (t - prev)
    if (padding > 0) {
      delays.push([prev, t - prev + padding, padding])
      extra += padding
    }
  }
  r.duration = settle + planted + (free + extra) * pace
  r.time = 0
  r.press = step ? r.duration * 0.52 : settle + 0.15 + (press - settle - 0.15) * pace
  // Reserve the same full duration and leave the player's reversal
  // cutoff at r.press. On a clear waist-high scramble, however, use
  // the slow 240 ms portion when the lead knee clears the lip and the
  // hips actually rise, rather than leaving the pelvis parked behind
  // the planted hands for nearly a quarter second. Keep the original
  // press timing for reaches near full extension and difficult lips.
  const driveBeat = !r.catchDuration && !r.cascade && !step && !tall
    ? smooth(1.48, 1.25, h) * smooth(0.35, 0.14, r.overhang || 0) * smooth(0.5, 0.25, r.shoulderRoll || 0)
    : 0
  const prep = mix(0.15, -0.10, driveBeat)
  const beforePress = max(0, prep)
  const plantClock = driveBeat ? settle + beforePress + (press - settle - beforePress) * pace : r.press
  r.sample = (t) => {
    // Keep r.time, press and duration in seconds. Every limb samples the
    // same clip instant in both directions, including during a retreat.
    const atGrip = t - plantClock + prep
    const moving =
      (settle ? ramp(t - settle) : t) - (planted ? ramp(atGrip) - ramp(atGrip - planted) : 0)
    let pose = t + moving * (1 / pace - 1)
    for (const [start, span, padding] of delays) {
      if (pose <= start) break
      pose -= padding * clamp((pose - start) / span)
    }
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
  if (!rock.travel && tryVault(p, forward, side, false, rock)) return true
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
  // Use the velocity into this wall, not a sideways scrape or camera turn.
  const momentum = smooth(0, 3.8, p.vx * r.dx + p.vz * r.dz)
  if (!path(r, momentum)) return false
  if (!r.catchDuration) {
    if (!clearAscent(r, p.colliders)) return false
    r.walkBlend = 0.12 + 0.042 * smooth(1.02, 1.7, r.rise)
    r.age = 0
  }
  // Only accelerate out onto confirmed, nearly level stone. Sample
  // once per climb, never while walking or while the camera is moving.
  r.runout =
    !r.cascade &&
    !r.catchDuration &&
    [-0.135, 0, 0.135].every((x) => abs(r.height(r.end + 0.31, x) - r.rise) < 0.085)
  r.drive = 0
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
  // Keep the stance at the same endpoint. A cubic ease on the last
  // few centimetres leaves the pelvis travelling *through* it when
  // pushing up; let go, look away, or retreat to finish at rest.
  const left = r.duration - r.time
  let carry = 0
  if (r.runout && !r.reverse && left < 0.14) {
    const intent = clamp(forward) * smooth(0.75, 0.98, cos(p.yaw - r.aim))
    r.drive += clamp(intent - r.drive, -dt * 11, dt * 11)
    const speed = 0.76 * r.drive * (1 - left / 0.14) ** 2
    r.body[0] -= speed * left
    if (intent > 0.05) carry = min(speed, 0.76 * intent)
    p.gaitDistance = p.step * 0.75 + 0.35
  }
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
  p.stride = max(carry * 0.59, p.stride * Math.exp(-18 * dt))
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
    p.vx = r.dx * carry
    p.vz = r.dz * carry
    p.stride = carry * 0.59
    p.running = 0
  }
}
