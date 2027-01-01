import { smooth } from './coast.js'
import { inRange } from './grackle-range.js'

// Sweep from the breast instead of the foot line. The wing envelope includes
// bank and upstroke. Only a brief constriction can be passed wings folded.
const spread = 0.214,
  folded = 0.105
function room(h, p, t, support, checkBed = true) {
  if (!inRange(p.x, p.z) || h.blocked?.(p.x, p.y + 0.09, p.z)) return 0
  if (checkBed && !h.aboveSurface?.(p.x, p.y - 1.25, p.z) && h.surface(p.x, p.z) > p.y + 0.004) return 0
  return h.canopy.clearance(p.x, p.y + 0.09, p.z, t, support?.type === 'branch' ? support : null)
}

// Allow the tighter body envelope only at the actual grip, not anywhere
// near the unbent crown. Pass the catalogued site through to clearance so
// other branches (including those on the same tree) still count.
function nearGrip(site, p, time) {
  if (!site?.crown) return false
  const q = site.sample ? site.sample(time) : site
  return (p.x - q.x) ** 2 + (p.y - q.y) ** 2 + (p.z - q.z) ** 2 < 0.24 ** 2
}

// 0 = blocked, 1 = folded wings only, 2 = free stroke. Most probes see
// clear air: don't evaluate either wind-bent perch unless a surface is near.
function flightRoom(f, h, p, time, checkBed = true) {
  let gap = room(h, p, time, null, checkBed)
  if (gap >= spread) return 2
  const grip = nearGrip(f.to, p, time) ? f.to : nearGrip(f.source, p, time) ? f.source : null
  if (grip?.type === 'branch') {
    gap = room(h, p, time, grip, checkBed)
    if (gap >= spread) return 2
  }
  return gap >= (grip ? 0.066 : folded) ? 1 : 0
}

// Look across the obstructed bearing for a gap. Probe its entrance and exit
// too so that a slit in one layer need not open into the next. Favor roomy
// passages close to the intended line and use both horizontal and vertical
// clearance, including for a steep hop up into a tree.
function findOpening(f, h, point, age, start) {
  const mid = point(f, age)
  const a = point(f, age - 0.06),
    b = point(f, age + 0.06)
  const dx = b.x - a.x,
    dy = b.y - a.y,
    dz = b.z - a.z
  const span = Math.hypot(dx, dz) || 1,
    len = Math.hypot(span, dy)
  const x = dz / span,
    z = -dx / span
  const u = (z * dy) / len,
    v = span / len,
    w = (-x * dy) / len
  const seconds = Math.min(age - start, f.duration - age)
  const width = Math.min(0.59, seconds)
  if (width < 0.14) return null
  for (const radius of [0.26, 0.53, 0.94, 1.46, 2.14]) {
    if (radius > width * 3.9) break
    let best = null,
      score = folded
    for (let i = 0; i < 12; i++) {
      const angle = (i * Math.PI) / 6
      const side = radius * Math.cos(angle),
        rise = radius * Math.sin(angle)
      const shift = { x: x * side + u * rise, y: v * rise, z: z * side + w * rise }
      let aperture = spread + 0.01
      for (const [p, offset] of [
        [mid, 0],
        [a, -0.06],
        [b, 0.06],
      ]) {
        const q = { x: p.x + shift.x, y: p.y + shift.y, z: p.z + shift.z }
        aperture = Math.min(aperture, room(h, q, f.start + age + offset))
        if (aperture <= score) break
      }
      if (aperture > score) {
        best = { ...shift, age, width }
        score = aperture
      }
      if (score >= spread) break
    }
    if (best) return best
  }
  return null
}

export function steer(f, age, p) {
  if (!f.gaps) return
  for (const g of f.gaps) {
    const k = 1 - smooth(0, g.width, Math.abs(age - g.age))
    p.x += g.x * k
    p.y += g.y * k
    p.z += g.z * k
  }
}

export function closeWings(f, age) {
  let amount = 0
  if (f.apertures)
    for (const [entry, exit] of f.apertures) {
      amount = Math.max(
        amount,
        smooth(entry - 0.117, entry - 0.027, age) * (1 - smooth(exit + 0.021, exit + 0.127, age)),
      )
    }
  return amount
}

// Check the actual timed flight including the coasts. The gap bends have
// zero slope at both ends. Repeat the sweep after every change to check
// the new path and reject detours that need implausibly fast turns.
export function threadCanopy(f, h, point, start = f.push) {
  const span = f.duration - start
  const n = Math.ceil(span * 48)
  for (let pass = 0; pass <= 3; pass++) {
    let previous = point(f, start)
    const apertures = []
    let blocked
    for (let j = 1; j <= n; j++) {
      const age = start + (span * j) / n
      const next = point(f, age)
      const dx = next.x - previous.x,
        dy = next.y - previous.y,
        dz = next.z - previous.z
      const length = Math.hypot(dx, dy, dz)
      if (length > (14.5 * span) / n) return false
      const samples = Math.ceil(length / 0.072) || 1
      for (let k = 1; k <= samples; k++) {
        const r = k / samples
        const p = { x: previous.x + r * dx, y: previous.y + r * dy, z: previous.z + r * dz }
        const elapsed = age - ((1 - r) * span) / n
        // The original arch has already been checked against the bed and
        // rocks. Check every displaced curve again, including its descent.
        const space = flightRoom(
          f,
          h,
          p,
          f.start + elapsed,
          !!f.gaps || !!f.to.sample || !!f.source?.sample,
        )
        if (!space) {
          blocked = elapsed
          break
        }
        if (space === 1) {
          const prev = apertures.at(-1)
          if (!prev || elapsed - prev[1] > 0.12) apertures.push([elapsed, elapsed])
          else prev[1] = elapsed
        }
      }
      if (blocked) break
      previous = next
    }
    if (!blocked) {
      if (apertures.some(([a, b]) => b - a > 0.32)) return false
      f.apertures = apertures
      return true
    }
    if (pass === 3) return false
    const gap = findOpening(f, h, point, blocked, start)
    if (!gap) return false
    ;(f.gaps ??= []).push(gap)
  }
}

// Look ahead again after takeoff. A new obstacle or an unexpected shift in
// wind phase can invalidate an opening. Bend only the unflown portion of
// the route, so the bird retains its current position and tangent.
export function watchAhead(b, t, point) {
  const f = b.flight,
    h = b.habitat
  if (!h.canopy || b.age < f.push || b.age < f.checkGap || f.duration - b.age < 0.12) return false
  f.checkGap = b.age + 0.09
  f.start = t - b.age
  const until = Math.min(f.duration, b.age + 0.52)
  for (let age = Math.min(b.age + 0.18, until); ; age = Math.min(age + 0.019, until)) {
    const time = f.start + age
    const p = point(f, age)
    const required = closeWings(f, age) > 0.94 ? 1 : 2
    if (flightRoom(f, h, p, time) < required) return true
    // Include touchdown itself. The final sample can be the first place
    // an encroaching blade crosses the feet, even on an otherwise clear arc.
    if (age === until) return false
  }
}
