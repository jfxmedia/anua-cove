// Survey the existing triangle edges once. The two terrain UVs are unused
// by the world-space sand and litter scans. Store the signed height from a
// hollow's floor in metres and three bytes, exact in a float32 mantissa.
// Sill height in quarter millimetres, storm rise in half millimetres
// with a sand flag, then contributing flow. Negative marks a spill route.
const units = 4000
export function rainBed(points, columns, pigment) {
  const n = points.count
  const chart = new Float32Array(2 * n)
  const next = new Int32Array(n), visits = new Uint8Array(n)
  const order = new Int32Array(n), root = new Int32Array(n)
  const area = new Float32Array(n), feed = new Float32Array(n), single = new Float32Array(n)
  const edges = [-1, 1, -columns, columns, 1 - columns, columns - 1]
  const p = points.array
  let count = 0
  // Steepest descent on the same diagonal as geometry.grid, accounting
  // for the nonuniform survey spacing. Ties drain flats in index order.
  for (let i = columns + 1; i < n - columns - 1; i++) {
    const j = 3 * i, x = p[j], y = p[j + 1], z = p[j + 2]
    if (y < -.03 || i % columns === 0 || (i + 1) % columns === 0) continue
    const dx = .5 * (p[j + 3] - p[j - 3])
    const dz = .5 * (p[j + 3 * columns + 2] - p[j - 3 * columns + 2])
    area[i] = feed[i] = dx * dz
    let best = i, grade = 0
    for (let k = 0; k < 6; k++) {
      const a = i + edges[k], b = 3 * a
      const drop = y - p[b + 1]
      if (drop < 0) continue
      const slope = drop * drop / ((x - p[b]) ** 2 + (z - p[b + 2]) ** 2)
      if (slope > grade || (slope === grade && a < best)) {
        grade = slope
        best = a
      }
    }
    next[i] = best
    if (best !== i) visits[best]++
  }
  // Accumulate upstream area in order from divides to outlets. Treat
  // submerged and exterior vertices as open drains, never as levees.
  for (let i = 0; i < n; i++) if (area[i] && !visits[i]) order[count++] = i
  const hollows = new Map()
  for (let j = 0; j < count; j++) {
    const i = order[j], a = next[i]
    if (i === a) {
      root[i] = i
      hollows.set(i, { bottom: p[i * 3 + 1], rim: Infinity, pool: 0 })
    } else if (area[a]) {
      feed[a] += feed[i]
      single[a] = Math.max(single[a], single[i] + area[i])
      if (!--visits[a]) order[count++] = a
    }
  }
  for (let j = count - 1; j >= 0; j--) {
    const i = order[j]
    root[i] = root[next[i]]
  }
  // The lowest edge crossing into a different catchment is the sill.
  for (let j = 0; j < count; j++) {
    const i = order[j]
    if (!root[i]) continue
    const bowl = hollows.get(root[i])
    for (let k = 0; k < 6; k++) {
      const a = i + edges[k]
      if (root[a] === root[i]) continue
      const rim = Math.max(p[3 * i + 1], p[3 * a + 1])
      if (rim < bowl.rim) {
        bowl.rim = rim
        bowl.sill = i
        bowl.out = a
      }
    }
  }
  for (let j = 0; j < count; j++) {
    const i = order[j]
    if (!root[i]) continue
    const bowl = hollows.get(root[i])
    if (p[3 * i + 1] < Math.min(bowl.rim, bowl.bottom + .06)) bowl.pool += area[i]
  }
  for (const [i, bowl] of hollows) {
    // Compressed storm time. Loose sand loses more to infiltration than
    // the forest floor. Run-on from adjacent slopes increases the rise,
    // bounded so the thin-film model never floods the terrain in depth.
    const soil = Math.min(1, Math.max(0, pigment[i * 3]))
    const gain = Math.min(3, Math.sqrt(feed[i] / Math.max(.001, bowl.pool)))
    const rise = (.005 + .011 * soil) * gain
    const sill = Math.min(255, Math.round(units * (bowl.rim - bowl.bottom)))
    const supply = Math.round(.5 * units * rise)
    bowl.code = 65536 * sill + 256 * (supply + (soil < .4 ? 128 : 0))
    bowl.spills = sill > 0 && sill < 2 * supply
  }
  for (let j = 0; j < count; j++) {
    const i = order[j], bowl = hollows.get(root[i])
    // Concentrate runoff at confluences. A planar slope with many
    // single-file paths should stay damp without turning into stripes.
    const width = Math.sqrt(area[i])
    const excess = Math.max(0, feed[i] - single[i] - area[i]) / width
    const flow = Math.round(255 * excess / (excess + 4))
    chart[2 * i] = bowl ? bowl.bottom - p[3 * i + 1] : -.06
    chart[2 * i + 1] = (bowl?.code ?? 0) + flow
  }
  // Connect only the low notch to its receiving slope. Terminate when
  // the thin trickle soaks in, reaches another pool, or leaves the patch.
  for (const bowl of hollows.values()) {
    if (!bowl.spills) continue
    let i = bowl.sill, distance = 0
    while (distance < 1.4 && area[i]) {
      const other = hollows.get(root[i])
      if (other && other !== bowl && p[3 * i + 1] < other.rim) break
      if (other !== bowl) chart[2 * i] = bowl.bottom - Math.max(bowl.rim, p[3 * i + 1])
      chart[2 * i + 1] = -(bowl.code + Math.round(255 * (1 - distance / 1.4)))
      const a = i === bowl.sill ? bowl.out : next[i]
      if (a === i) break
      distance += Math.hypot(p[i * 3] - p[a * 3], p[i * 3 + 2] - p[a * 3 + 2])
      i = a
    }
  }
  return chart
}

// A single common plane rises from the bottom of each bowl. Keep the
// signed depth through interpolation so the shoreline can move continuously.
export const rainBedVertex = `
#if defined(GROUND) && !defined(SUN_PASS)
uniform vec4 rainState;
vec2 rainWater(vec2 site){
 float code=abs(site.y);
 float sill=floor(code/65536.)*.00025;
 float supply=mod(floor(code/256.),256.);
 float storage=rainState.z;
 if(supply>=128.)storage*=.38+.62*storage;
 float rise=mod(supply,128.)*.0005*storage;
 float flow=mod(code,256.)/255.;
 if(site.y<0.)flow*=smoothstep(sill,sill+.002,rise);
 return vec2(site.x+min(sill,rise),flow);
}
#endif
`
