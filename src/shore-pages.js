import * as T from 'three'

// The original survey keeps its 9.375 cm grid. A second page covers every
// outer beach at 26.56 cm. Same simulation, world clock and shader samplers.
// The wake and reflected wavelets remain at 20 and 24 samples/m respectively.
export const pages = [
  { left: -24, south: -12, span: 48 },
  { left: -68, south: -30, span: 136 },
]

// Signed distance used by shoreLookup in the surface shader below.
export function surveyDistance(x, z) {
  return Math.max(Math.abs(x) - 20, -9.5 - z, z - 21)
}

export function pageIndex(x, z) {
  return +(surveyDistance(x, z) > 0)
}

function extend(box, x, y, width, height) {
  const right = Math.max(box.x + box.width, x + width)
  const end = Math.max(box.start + box.count, y + height)
  box.x = Math.min(x, box.x)
  box.start = Math.min(y, box.start)
  box.width = right - box.x
  box.count = end - box.start
}

export function shoreRows(cells, width, rows, pages) {
  const bands = new Array(pages).fill(null)
  for (const { i } of cells) {
    const y = Math.floor(i / width)
    const row = y % rows
    const x = i % width
    const band = (bands[Math.floor(y / rows)] ??= { x, width: 1, start: row, count: 1 })
    extend(band, x, row, 1, 1)
  }
  return bands
}

export function surveyIndex(x, z, w, pageCount) {
  return surveyLayerIndex(x, z, w, pageCount === 1 ? 0 : pageIndex(x, z))
}

export function surveyLayerIndex(x, z, w, layer) {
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

const shoreDistance = 'max(abs(p.x)-20.,max(-9.5-p.y,p.y-21.))'
const homeUV = '(p+vec2(24.,12.))/vec2(48.,36.)'
const outerUV = '(p+vec2(68.,30.))/vec2(136.,102.)'

// The same UV selection is used by ground, water, obstacles, contact
// and ripple forcing. The overlap stays well inside both filtering gutters.
export const shorePagesGLSL = `
vec3 shoreUV(vec2 p) {
 if(abs(p.x)>20. || p.y< -9.5 || p.y>21.)return vec3(${outerUV},1.);
 return vec3(${homeUV},0.);
}
// Both surveys are populated through the overlap. Cross-fade only the
// last metre at the headlands and keep a single fetch elsewhere.
vec4 shoreRead(highp sampler2DArray field, vec2 p, float band){
 float d=${shoreDistance};
 vec3 home=vec3(${homeUV},band);
 vec3 outer=vec3(${outerUV},band+1.);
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

// Water reads history, rock exposure and both current bands at one
// position. Share the choice of survey, coordinates and blend across them.
// Within the metre of overlap use the outer page as the primary sample.
// Both masks are exactly one there. Even at the closest edge the home
// margin is 2/36 (> .043) and the outer margin is 20/102 (> .012).
export const shoreLookupGLSL = `
struct ShoreLookup {
 vec3 primary;
 vec2 home;
 float weight;
 bool overlap;
};
ShoreLookup shoreLookup(vec2 p){
 float d=${shoreDistance};
 vec2 home=${homeUV};
 vec2 outer=${outerUV};
 vec3 uv=d<=-.5 ? vec3(home,0.) : vec3(outer,1.);
 return ShoreLookup(uv,home,smoothstep(-.5,.5,d),abs(d)<.5);
}
vec4 shoreRead(highp sampler2DArray field,ShoreLookup lookup,float band){
 vec4 value=textureLod(field,vec3(lookup.primary.xy,band+lookup.primary.z),0.);
 if(!lookup.overlap)return value;
 return mix(textureLod(field,vec3(lookup.home,band),0.),value,lookup.weight);
}
`

// Partition the fixed survey into at most four upload rectangles once
// at load. Minimise transferred texels, including holes between active
// rows, rather than giving the narrow spring the full beach width.
export function surveyBands(cells, width, height) {
  const rows = shoreRows(cells, width, 1, height)
  const active = []
  rows.forEach((r, y) => {
    if (r) active.push({ ...r, start: y })
  })
  const n = active.length
  const cost = new Float64Array(n + 1).fill(Infinity)
  cost[0] = 0
  const cuts = []
  for (let slot = 0; slot < Math.min(n, 4); slot++) {
    const cut = new Uint32Array(n + 1)
    // Descending ends keep every shorter prefix at the prior budget.
    for (let end = n; end > slot; end--) {
      const box = { ...active[end - 1] }
      let best = Infinity
      for (let i = end - 1; i >= slot; i--) {
        const r = active[i]
        extend(box, r.x, r.start, r.width, 1)
        const area = cost[i] + box.count * box.width
        if (area < best) {
          best = area
          cut[end] = i
        }
      }
      cost[end] = best
    }
    cuts.push(cut)
  }
  const spans = []
  let end = n
  for (let slot = cuts.length - 1; slot >= 0; slot--) {
    const first = cuts[slot][end]
    const box = { ...active[first], slot }
    for (let i = first + 1; i < end; i++) {
      const r = active[i]
      extend(box, r.x, r.start, r.width, 1)
    }
    spans.unshift(box)
    end = first
  }
  return spans
}

export function foamDecay(seconds) {
  return Math.exp(-seconds / 1.17)
}

// Sort only exterior cells into contiguous strips. No allocation when the
// eye moves. A margin beyond the wake and spray gives the foam time to form.
export function sectors(cells, pageSize, advected) {
  const groups = new Map()
  let firstOuter = cells.length
  for (let id = 0; id < cells.length; id++) {
    const c = cells[id]
    if (c.i < pageSize) {
      advected[c.i] = 1
      continue
    }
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
      // The existing occupancy byte also identifies the clock for a
      // returning splash. The outer page spans at most 18 × 13 blocks.
      advected[cell.i] = 2 + blocks.length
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
  const previous = []
  let tick = 0
  const home = { start: 0, count: firstOuter }
  const all = [home, ...blocks]
  // The upcoming solve already charges time since the last survey.
  // Catch up only earlier missed ticks, once, before copying to a
  // worker or mixing fresh bubbles. Both frozen slots need the same
  // value if this block stays asleep or dispatch falls back locally.
  function catchUp(block, s) {
    const since = block.foamTime
    if (since === s.last) return
    block.foamTime = s.last
    if (since === undefined || since < 0) return
    const decay = foamDecay(s.last - since)
    if (block === home && block.water) {
      // Walk the four disjoint upload bands in memory order. Holes in
      // them are zero here. Off-grid drops live in offshoreFoam.
      const { foam, nextFoam, w } = s
      for (const span of block.water) {
        let at = span.start * w + span.x
        for (let row = 0; row < span.count; row++, at += w)
          for (let i = at; i < at + span.width; i++) nextFoam[i] = foam[i] *= decay
      }
      return
    }
    for (let j = block.start; j < block.start + block.count; j++) {
      const i = cells[j].i
      s.foam[i] *= decay
      s.nextFoam[i] = s.foam[i]
    }
  }
  return {
    ranges,
    firstOuter,
    resetFoam() {
      for (const block of all) block.foamTime = undefined
    },
    resumeFoam(s, owner) {
      if (owner) catchUp(all[owner - 1], s)
      else for (const block of ranges) catchUp(block, s)
    },
    // Selection also runs between ticks. Only a completed survey swaps
    // buffers. Freeze each departing block in both slots exactly once.
    preserveFoam(foam, next, time, first) {
      // A drop may have landed before the first survey, on a distant
      // block. Start its clock here, even if the block is still asleep.
      if (first) for (const block of all) if (block.foamTime < 0) block.foamTime = time
      tick++
      for (const block of ranges) {
        block.foamTime = time
        block.resumed = block.tick !== tick - 1
        block.tick = tick
      }
      for (const block of previous) {
        if (block.tick === tick) continue
        if (block === home) next.set(foam.subarray(0, pageSize))
        else {
          for (let j = block.start; j < block.start + block.count; j++) {
            const i = cells[j].i
            next[i] = foam[i]
          }
        }
      }
      previous.length = 0
      for (const block of ranges) previous.push(block)
    },
    // The water survey is fixed after geology runs. Bound each block once.
    indexRows(width) {
      const rows = pageSize / width
      for (const block of all) {
        const part = cells.slice(block.start, block.start + block.count)
        block.layer = block === home ? 0 : 1
        if (block === home) block.water = surveyBands(part, width, rows)
        else block.water = shoreRows(part, width, rows, 2).slice(1).filter(Boolean)
      }
      this.indexed = true
    },
    select(p, inland = false) {
      ranges.length = 0
      const cove = !p || (!inland && Math.abs(p.x) < 32 && p.z > -22 && p.z < 34)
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

// A texture can go unused across multiple ticks. Union all pending rows
// until the renderer consumes its layer updates, including off-grid foam.
export function markRows(texture, layer, start, count, x = 0, width = texture.image.width, slot) {
  const spans = (texture.userData.updateRows ??= [])
  // The exterior page can receive many wandering blocks, so keep it
  // merged. Rock history uses two boxes per layer from the native solver.
  const split = layer % 2 === 0 && texture.image.depth <= 4
  const boxes = (spans[layer] ??= Array.from({ length: split ? 4 : 2 }, () => ({})))
  if (!texture.layerUpdates.has(layer)) {
    for (const box of boxes) box.count = 0
    texture.addLayerUpdate(layer)
  }
  // Indexed survey writes keep their planned slot. Stray foam marks
  // and stone history union with a nearby box until the next draw.
  const eighth = Math.floor(start / Math.ceil(texture.image.height / 8))
  const band = split ? Math.min(3, Math.max(0, eighth - 1)) : +(start >= texture.image.height / 2)
  const span = boxes[slot ?? (layer % 2 ? 0 : band)]
  if (span.count) extend(span, x, start, width, count)
  else {
    span.x = x
    span.width = width
    span.start = start
    span.count = count
  }
}

// First allocation, resets and context restoration need the whole image.
export function uploadPage(texture, active, bands = 1) {
  if (texture.userData.resident && texture.image.depth === bands * 2) {
    if (active.indexed) {
      for (const block of active.ranges) {
        for (const span of block.water) {
          for (let band = 0; band < bands; band++)
            markRows(texture, band * 2 + block.layer, span.start, span.count, span.x, span.width, span.slot)
        }
      }
    } else {
      for (let band = 0; band < bands; band++) {
        if (active.cove) texture.addLayerUpdate(band * 2)
        if (active.outer) texture.addLayerUpdate(band * 2 + 1)
      }
    }
    if (!texture.layerUpdates.size) return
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
