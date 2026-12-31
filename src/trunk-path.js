// World-space bark sections, from the root to the first fork or crown.
// Keep these separate from the broad footprints for walking and from the
// distant canopy proxies. A loaded hand samples its own height on the stem.
export function trunkPath(rings) {
  return { bottom: rings[0].y, top: rings.at(-1).y, rings }
}

export function trunkAt({ rings }, y, out = {}) {
  let lo = 0, hi = rings.length - 1
  while (hi - lo > 1) {
    const mid = (hi + lo) >> 1
    if (y < rings[mid].y) hi = mid
    else lo = mid
  }
  const a = rings[lo], b = rings[hi]
  const t = Math.max(0, Math.min(1, (y - a.y) / (b.y - a.y)))
  out.x = a.x + t * (b.x - a.x)
  out.z = a.z + t * (b.z - a.z)
  out.r = a.r + t * (b.r - a.r)
  return out
}
