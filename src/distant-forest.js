import { BufferGeometry, Float32BufferAttribute } from 'three'

// Both sides of a tree transition measure the same rest origin, including
// after a camera cut. A young tree uses the same blend over its shorter reach.
export const crownBlend = 48 / 66
export const midstoryEnd = 84
export const westernReach = 200

// A closed volume keeps the underside and the crown visible together from a
// slope. Fit the outer shoots of each scanned growth variant once, in object
// space. A small number of strays should not inflate the entire silhouette.
function envelope(scan, sides) {
  const p = scan.attributes.position
  const buckets = Array.from({ length: sides }, () => [])
  let x = 0, z = 0
  for (let i = 0; i < p.count; i++) {
    x += p.getX(i)
    z += p.getZ(i)
  }
  x /= p.count
  z /= p.count
  const step = Math.PI * 2 / sides
  for (let i = 0; i < p.count; i++) {
    const dx = p.getX(i) - x, dz = p.getZ(i) - z
    const sector = (sides + Math.round(Math.atan2(dz, dx) / step)) % sides
    buckets[sector].push(Math.hypot(dx, dz))
  }
  const widths = buckets.map((a) => {
    a.sort((u, v) => u - v)
    return a[Math.floor(0.87 * a.length)] ?? 0.32
  })
  return { x, z, widths }
}

// The two UV channels identify the stem and local height, respectively.
// Adjacent rings share normals. Only the leafy parts get a broken outline.
function silhouette(form, scan) {
  const { sides, low, high, radius, stem, lean = 0 } = form
  const { x, z, widths } = scan ? envelope(scan, sides) : { x: lean, z: 0 }
  const positions = [], uv = [], indices = []
  function vertex(x, y, z, wood = 0) {
    positions.push(x, y, z)
    uv.push(wood, (y - low) / (high - low))
    return positions.length / 3 - 1
  }
  function join(lower, upper, n) {
    for (let k = 0; k < n; k++) {
      const j = (k + 1) % n
      indices.push(lower + k, upper + k, upper + j, upper + j, lower + j, lower + k)
    }
  }
  const foot = vertex(x * 0.45, low, z * 0.45)
  const tip = vertex(x * 1.22, high, z * 1.32)
  let previous
  for (const f of form.rings) {
    const start = positions.length / 3
    for (let k = 0; k < sides; k++) {
      const angle = k * Math.PI * 2 / sides + 0.44 * f
      const level = f + 0.09 * Math.sin(k * 4.93 + f * 5.1)
      const spread = (widths?.[k] ?? radius) * (0.96 + 0.11 * Math.sin(k * 2.41 + f * 4))
      vertex(x + spread * Math.cos(angle), low + (high - low) * level, z + spread * Math.sin(angle))
      const j = (k + 1) % sides
      if (previous === undefined) indices.push(foot, start + k, start + j)
    }
    if (previous !== undefined) join(previous, start, sides)
    previous = start
  }
  for (let k = 0; k < sides; k++) indices.push(tip, previous + (k + 1) % sides, previous + k)
  if (stem) {
    const start = positions.length / 3
    for (const t of [0, 1]) {
      const r = stem * (1.25 - t * 0.62)
      for (let k = 0; k < 3; k++) {
        const a = k * Math.PI * 2 / 3
        vertex(x * 0.51 * t + r * Math.cos(a), t * (low + 0.22), z * 0.51 * t + r * Math.sin(a), 1)
      }
    }
    join(start, start + 3, 3)
  }
  return canopyGeometry(positions, uv, indices)
}
function canopyGeometry(positions, uv, indices) {
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(positions, 3))
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2))
  g.setIndex(indices)
  g.computeVertexNormals()
  return g
}

// Unit fronds radiate around the actual leaning crown. The young spears
// rise while the older skirt bends down through the horizontal.
function palmFan() {
  const positions = [], uv = [], indices = []
  for (let i = 0; i < 14; i++) {
    const f = i / 13, a = i * 2.399963
    const pitch = 1.42 - 1.72 * f
    const fall = 0.5 + 0.86 * Math.sqrt(f)
    const half = 0.4 + 0.18 * Math.sin(Math.PI * f)
    const dx = Math.cos(a), dz = Math.sin(a)
    const k = positions.length / 3
    let r = 0, y = 0
    for (const t of [0, 0.5, 1]) {
      if (t) {
        const angle = pitch - fall * (t - 0.25)
        r += half * Math.cos(angle)
        y += half * Math.sin(angle)
      }
      const width = t === 0.5 ? 0.18 : t ? 0.045 : 0.065
      for (const side of [-width, width]) {
        positions.push(dx * r - dz * side, y + side * 0.33 * Math.sin(a), dz * r + dx * side)
        uv.push(0, 0.54 + 0.43 * y)
      }
    }
    for (const j of [k, k + 2]) indices.push(j, j + 2, j + 3, j, j + 3, j + 1)
  }
  return canopyGeometry(positions, uv, indices)
}

function palmStem() {
  const positions = [], uv = [], indices = []
  for (let j = 0; j < 3; j++) {
    const angle = j * Math.PI * 2 / 3
    for (const t of [0, 1]) {
      const r = 1.25 - 0.32 * t
      positions.push(r * Math.cos(angle), t, r * Math.sin(angle))
      uv.push(1, t)
    }
    const a = j * 2, b = (a + 2) % 6
    indices.push(a, a + 1, b, b, a + 1, b + 1)
  }
  return canopyGeometry(positions, uv, indices)
}

const matureTree = { sides: 8, low: 0.29, high: 1.04, rings: [0.44, 0.78], stem: 0.024 }
const sapling = { ...matureTree, sides: 6, rings: [0.61] }
const western = { ...sapling, sides: 7 }
const ramon = { sides: 7, low: 0.47, high: 1.02, rings: [0.33, 0.73], radius: 0.244, stem: 0.023 }
const ridge = {
  grape: { sides: 7, low: 0.17, high: 1.08, rings: [0.42, 0.72], radius: 0.56, stem: 0.041, lean: 0.24 },
  trumpet: { sides: 6, low: 0.61, high: 1.06, rings: [0.62], radius: 0.26, stem: 0.014, lean: 0.12 },
  gumbo: { sides: 7, low: 0.28, high: 1.04, rings: [0.41, 0.74], radius: 0.43, stem: 0.039, lean: 0.12 },
}
const shrub = { sides: 5, low: 0.03, high: 1, rings: [0.52], radius: 0.5 }
const scrub = { ...shrub, sides: 6, rings: [0.36, 0.71] }

// Queue lightweight placements while the detailed batches flush. The
// proxies share their transforms and never add contact, perches or shadows.
export function distantForest(env) {
  const stands = new Map(), shrubs = new Map()
  function stand(name, form, reach, scan) {
    let sites = stands.get(name)
    if (!sites) {
      const id = 'distant-' + name
      const g = typeof form === 'function' ? form() : silhouette(form, scan)
      const low = form === shrub
      g.userData.distant = {
        minRange: crownBlend * reach,
        detailRange: reach,
        canopyEnd: low ? midstoryEnd : Infinity,
        // Dune beds use the shorter blade cutoff in the reduced
        // profile. There the reflection also loses its detailed leaves.
        reducedRange: form === scrub ? 18 : reach,
        mirrorFallback: form !== ridge.grape && form !== scrub && form !== western &&
          form !== palmFan && form !== palmStem,
        reducedMirrorFallback: form === scrub,
      }
      env.meshes[id] = g
      const flags = ['CANOPY', 'DISTANT', 'RANGE_FADE', 'DOUBLE']
      if (low) flags.push('MIDSTORY')
      const material = env.material('earth', flags)
      stands.set(name, sites = { id, material, items: [] })
    }
    return sites.items
  }
  return {
    tree(leaves, x, y, z, sx, height, sz, yaw, tint, mature) {
      const name = (mature ? 'crown-' : 'sapling-') + leaves
      stand(name, mature ? matureTree : sapling, mature ? 66 : 38, env.meshes[leaves])
        .push([x, y, z, sx, height, sz, yaw, tint])
    },
    western(leaves, x, y, z, height, yaw, tint) {
      stand('western-' + leaves, western, westernReach, env.meshes[leaves])
        .push([x, y, z, height, height, height, yaw, tint])
    },
    palm(x, y, z, h, lx, lz, radius, drift, tone) {
      // Use the midpoint of the same arc as the full bark mesh. Start the
      // overlap one frond length earlier to cover the tips facing away.
      const stems = stand('coconut-stems', palmStem, westernReach - 8)
      const tint = [tone, tone, tone * 0.84]
      const w = 0.16 * (0.72 + h * 0.038)
      const mx = 0.415 * lx + drift, mz = 0.415 * lz
      function segment(x, y, z, dx, dz, width) {
        const yaw = -Math.atan2(dz, dx)
        const tilt = -Math.atan2(Math.hypot(dx, dz), h / 2)
        stems.push([x, y, z, width, Math.hypot(dx, h/2, dz), width, yaw, tint, tilt])
      }
      segment(x, y, z, mx, mz, w)
      segment(x + mx, y + h/2, z + mz, lx - mx, lz - mz, w * 0.8)
      stand('coconut-fronds', palmFan, westernReach - 8)
        .push([x + lx, y + h, z + lz, radius, radius, radius, x * 3.1 + z * 0.7, tint])
    },
    ramon(x, y, z, height, yaw, tint) {
      // This species is assembled from separate branch tips. Begin the
      // overlap sooner to cover the upper shoots on the far side.
      stand('ramon', ramon, 54).push([x, y, z, height, height, height, yaw, tint])
    },
    ridge(species, x, y, z, height, aspect) {
      const tint = species === 'grape' ? [0.95, 0.87, 0.65] : [0.87, 1, 0.84]
      stand(species, ridge[species], 60).push([x, y, z, height, height, height, -aspect, tint])
    },
    scrub(x, y, z, width, height, yaw, tint) {
      stand('scrub', scrub, 40).push([x, y, z, width, height, width, yaw, tint])
    },
    shrub(x, y, z, width, height, yaw, tint = [0.52, 0.68, 0.48]) {
      // Keep a real dominant plant per small patch, never a centroid that
      // might migrate onto the tread, into a clearing or across a bank.
      if (height < 1) return
      const key = Math.floor(x / 1.5) + 4096 * Math.floor(z / 1.5)
      const old = shrubs.get(key)
      if (!old || old[4] < height) shrubs.set(key, [x, y, z, width, height, width, yaw, tint])
    },
    finish(flush = true) {
      if (shrubs.size) {
        const clumps = stand('midstory', shrub, 22)
        for (const item of shrubs.values()) clumps.push(item)
      }
      for (const { id, material, items } of stands.values()) {
        for (const [x, y, z, sx, sy, sz, yaw, tint, tilt] of items)
          env.batch(id, material, x, y, z, sx, sy, sz, yaw, tint, false, true, tilt)
      }
      if (flush && stands.size) env.flush()
      stands.clear()
      shrubs.clear()
    },
  }
}
