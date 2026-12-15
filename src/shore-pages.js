import * as T from 'three'

// The original survey keeps its 9.375 cm grid. A second page covers every
// outer beach at 26.56 cm. Same simulation, world clock and shader samplers.
// The wake and reflected wavelets remain at 20 and 24 samples/m respectively.
export const pages = [
  { left: -24, south: -12, span: 48 },
  { left: -68, south: -30, span: 136 },
]

export function pageIndex(x, z) {
  return Math.abs(x) > 20 || z < -9.5 || z > 21 ? 1 : 0
}

export function shoreRows(cells, width, rows, pages) {
  const bands = new Array(pages).fill(null)
  for (const { i } of cells) {
    const y = Math.floor(i / width)
    const row = y % rows
    const band = (bands[Math.floor(y / rows)] ??= { start: row, count: 1 })
    const end = Math.max(band.start + band.count, row + 1)
    band.start = Math.min(row, band.start)
    band.count = end - band.start
  }
  return bands
}

export function surveyIndex(x, z, w, pageCount) {
  const layer = pageCount === 1 ? 0 : pageIndex(x, z)
  const { left, south, span } = pages[layer]
  const a = Math.floor(((x - left) * w) / span),
    b = Math.floor(((z - south) * w) / span)
  if (a < 0 || b < 0 || a >= w || b >= w * 0.75) return -1
  return a + w * (b + layer * w * 0.75)
}

export function layered(data, w, h, count, format = T.RGBAFormat) {
  const t = new T.DataArrayTexture(data, w, h / count, count)
  t.format = format
  t.minFilter = t.magFilter = T.LinearFilter
  t.onUpdate = () => {
    t.userData.resident = true
  }
  t.needsUpdate = true
  return t
}

// The same UV selection is used by ground, water, obstacles, contact
// and ripple forcing. The overlap stays well inside both filtering gutters.
export const shorePagesGLSL = `
vec3 shoreUV(vec2 p) {
 if(abs(p.x)>20. || p.y< -9.5 || p.y>21.)return vec3((p+vec2(68.,30.))/vec2(136.,102.),1.);
 return vec3((p+vec2(24.,12.))/vec2(48.,36.),0.);
}
// Both surveys are populated through the overlap. Cross-fade only the
// last metre at the headlands and keep a single fetch elsewhere.
vec4 shoreRead(highp sampler2DArray field, vec2 p, float band){
 float d=max(abs(p.x)-20.,max(-9.5-p.y,p.y-21.));
 vec3 home=vec3((p+vec2(24.,12.))/vec2(48.,36.),band);
 vec3 outer=vec3((p+vec2(68.,30.))/vec2(136.,102.),band+1.);
 if(d<=-.5)return textureLod(field,home,0.);
 vec4 other=textureLod(field,outer,0.);
 if(d>=.5)return other;
 return mix(textureLod(field,home,0.),other,smoothstep(-.5,.5,d));
}
float shoreMask(vec3 st){
 vec2 d=min(st.xy,1.-st.xy);
 return smoothstep(0.,st.z>.5?.012:.043,min(d.x,d.y));
}
`

// Sort only exterior cells into contiguous strips. No allocation when the
// eye moves. A margin beyond the wake and spray gives the foam time to form.
export function sectors(cells, pageSize) {
  const groups = new Map()
  let firstOuter = cells.length
  for (let id = 0; id < cells.length; id++) {
    const c = cells[id]
    if (c.i < pageSize) continue
    firstOuter = Math.min(firstOuter, id)
    const x = Math.floor(c.x / 8),
      z = Math.floor(c.z / 8),
      key = x + 64 * z
    if (!groups.has(key)) groups.set(key, { x: 8 * x + 4, z: 8 * z + 4, cells: [] })
    groups.get(key).cells.push(c)
  }
  cells.length = firstOuter
  const blocks = []
  for (const group of groups.values()) {
    const start = cells.length
    let left = Infinity,
      right = -Infinity,
      south = Infinity,
      north = -Infinity
    for (const cell of group.cells) {
      cells.push(cell)
      if (cell.y < -0.48) continue
      left = Math.min(left, cell.x)
      right = Math.max(right, cell.x)
      south = Math.min(south, cell.z)
      north = Math.max(north, cell.z)
    }
    blocks.push({
      x: group.x,
      z: group.z,
      start,
      count: cells.length - start,
      left,
      right,
      south,
      north,
    })
  }
  function nearBreaker(b) {
    const dx = Math.max(0, b.left - this.x, this.x - b.right)
    const dz = Math.max(0, b.south - this.z, this.z - b.north)
    return dx * dx + dz * dz < 12 * 12
  }
  const ranges = []
  const home = { start: 0, count: firstOuter }
  return {
    ranges,
    firstOuter,
    select(p) {
      ranges.length = 0
      const cove = !p || (Math.abs(p.x) < 32 && p.z > -22 && p.z < 34)
      // In the inlet, the offshore overlap mostly contains submerged cells.
      // Warm the exterior page before its first observable breaking front.
      const nearOuter = !p || !cove || p.z < -12 || blocks.some(nearBreaker, p)
      if (cove) ranges.push(home)
      let active = 0
      if (nearOuter)
        for (const block of blocks) {
          if (p && (block.x - p.x) ** 2 + (block.z - p.z) ** 2 > 24 ** 2) continue
          ranges.push(block)
          active += block.count
        }
      this.count = active + (cove ? firstOuter : 0)
      this.cove = cove
      this.outer = active > 0
    },
  }
}

// Do not upload the opposite coast's unchanged texture layers on every tick.
// Three's first allocation and context restoration need the entire image.
export function uploadPage(texture, active, bands = 1) {
  if (texture.userData.resident && texture.image.depth === bands * 2) {
    for (let band = 0; band < bands; band++) {
      if (active.cove) texture.addLayerUpdate(band * 2)
      if (active.outer) texture.addLayerUpdate(band * 2 + 1)
    }
    if (!active.cove && !active.outer) return
  }
  texture.needsUpdate = true
}

// Refresh the candidates once per 4 m of travel. Keep the original
// iteration order, including the emission RNG order inside the true radius.
export function nearbySources(sites, radius, onLeave) {
  const group = []
  let x, z
  return (player) => {
    const a = Math.floor(player.x / 4) * 4,
      b = Math.floor(player.z / 4) * 4
    if (x === a && z === b) return group
    x = a
    z = b
    if (onLeave)
      for (const site of group) {
        if (Math.abs(site.x - player.x) > radius || Math.abs(site.z - player.z) > radius) onLeave(site)
      }
    group.length = 0
    for (const site of sites) {
      if (
        site.x >= a - radius &&
        site.x <= a + 4 + radius &&
        site.z >= b - radius &&
        site.z <= b + 4 + radius
      )
        group.push(site)
    }
    return group
  }
}
