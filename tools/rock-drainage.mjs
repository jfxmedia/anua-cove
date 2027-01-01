import { beachMesh } from '../src/beach-mesh.js'
import { wetAssets, strand } from '../src/wet-assets.js'
// Run with node tools/rock-drainage.mjs after repacking the rock scans.
// All rock instances are upright. Rotation about Y preserves gravity, so
// each scan can reuse the same drainage network at every placement.
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import sharp from 'sharp'
import { clamp, rng, smooth } from '../src/coast.js'

const root = 'public/assets/'
const { max, min, hypot, sqrt, exp, abs, cos, sin, floor, ceil } = Math
// Distances in fractions of the scan's maximum horizontal extent.
const separation = 0.0053,
  reach = 0.0134,
  bucket = 1 / 64
function point(x, y, z, nx, ny, nz, detail) {
  return { x, y, z, nx, ny, nz, detail, potential: y + detail * max(0.3, ny), basin: 0 }
}
function d2(a, b) {
  return (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2
}
function aligned(a, b) {
  return a.nx * b.nx + a.ny * b.ny + a.nz * b.nz > 0.34
}
// Samples on the true triangle surfaces. UV coordinates are used only for
// reading scanned displacement and storing the final result, never for routing.
async function scan(name, size) {
  const asset = wetAssets[name],
    id = asset.material || name
  let g
  if (asset.beach) g = beachMesh(name)
  else {
    const input = await readFile(root + (asset.model || name) + '.glb')
    g = (await new GLTFLoader().parseAsync(Uint8Array.from(input).buffer, '')).scene.children[0].geometry
  }
  g.computeBoundingBox()
  const { min: lo, max: hi } = g.boundingBox
  const scale = 1 / max(hi.x - lo.x, hi.z - lo.z)
  const normal = asset.normal
    ? await sharp(root + id + '-n.webp')
        .resize(size, size)
        .ensureAlpha()
        .raw()
        .toBuffer()
    : null
  const arm = asset.arm
    ? await sharp(root + id + '-arm.webp')
        .resize(size, size)
        .removeAlpha()
        .raw()
        .toBuffer()
    : null
  const { position: pos, normal: n, uv } = g.attributes,
    ix = g.index.array
  const pix = new Array(size * size)
  const vertex = (i) => [
    uv.getX(i) * size - 0.5,
    uv.getY(i) * size - 0.5,
    (pos.getX(i) - lo.x) * scale,
    (pos.getY(i) - lo.y) * scale,
    (pos.getZ(i) - lo.z) * scale,
    n.getX(i),
    n.getY(i),
    n.getZ(i),
  ]
  for (let i = 0; i < ix.length; i += 3) {
    const a = vertex(ix[i]),
      b = vertex(ix[i + 1]),
      c = vertex(ix[i + 2])
    const u = b[0] - a[0],
      v = b[1] - a[1],
      r = c[0] - a[0],
      s = c[1] - a[1],
      det = u * s - r * v
    if (abs(det) < 1e-6) continue
    const x0 = max(0, ceil(min(a[0], b[0], c[0]))),
      x1 = min(size - 1, floor(max(a[0], b[0], c[0])))
    const y0 = max(0, ceil(min(a[1], b[1], c[1]))),
      y1 = min(size - 1, floor(max(a[1], b[1], c[1])))
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const wb = ((x - a[0]) * s - (y - a[1]) * r) / det,
          wc = ((y - a[1]) * u - (x - a[0]) * v) / det,
          wa = 1 - wb - wc
        if (wa < 0 || wb < 0 || wc < 0) continue
        const k = y * size + x,
          interp = (j) => a[j] * wa + b[j] * wb + c[j] * wc
        const nx = interp(5),
          ny = interp(6),
          nz = interp(7),
          len = hypot(nx, ny, nz) || 1
        const detail =
          (normal ? 0.0056 * (normal[4 * k + 3] / 255 - 0.52) : 0) -
          (arm ? 0.0018 * (1 - arm[3 * k] / 255) : 0)
        pix[k] = point(interp(2), interp(3), interp(4), nx / len, ny / len, nz / len, detail)
      }
  }
  return { pix, x0: (hi.x - lo.x) * scale * 0.5, z0: (hi.z - lo.z) * scale * 0.5 }
}
// A randomized, minimum-distance surface graph avoids preferred grid
// directions and connects flow across seams between texture islands.
function graph(pixels) {
  const rand = rng(29301),
    points = [],
    order = []
  for (let i = 0; i < pixels.length; i++) if (pixels[i]) order.push(i)
  const bins = new Map()
  function key(p) {
    return floor(p.x / bucket) + 128 * floor(p.y / bucket) + 16384 * floor(p.z / bucket)
  }
  const offsets = []
  for (let z = -1; z <= 1; z++)
    for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) offsets.push(x + 128 * y + 16384 * z)
  function visit(p, fn) {
    const k = key(p)
    for (const offset of offsets) {
      const bin = bins.get(k + offset)
      if (!bin) continue
      for (const q of bin) {
        const d = d2(p, q)
        if (d < reach * reach && aligned(p, q) && fn(q, d)) return true
      }
    }
    return false
  }
  for (let j = order.length - 1; j >= 0; j--) {
    const k = floor(rand() * (j + 1)),
      p = pixels[order[k]]
    order[k] = order[j]
    if (visit(p, (_, d) => d < separation * separation)) continue
    const id = key(p)
    if (!bins.has(id)) bins.set(id, [])
    bins.get(id).push(p)
    p.links = []
    points.push(p)
  }
  for (const p of points) {
    let valley = 0,
      bend = 0
    visit(p, (q, sq) => {
      if (q === p) return
      const d = sqrt(sq)
      p.links.push({ q, d })
      // Signed displacement from the tangent plane is positive in a groove.
      valley += ((q.x - p.x) * p.nx + (q.y - p.y) * p.ny + (q.z - p.z) * p.nz) / d
      bend += p.detail - q.detail
    })
    const num = max(1, p.links.length)
    p.valley = clamp((valley * 5.6 - bend * 225) / num, -0.75, 0.75)
    p.potential -= 0.0017 * p.valley
  }
  return { points, visit }
}

// Priority flood from the underside. A basin fills up to its lowest spill
// point. The flood rank gives equal-height cells a consistent outlet.
export function drainage(points) {
  const heap = []
  function push(p) {
    let i = heap.length
    while (i > 0) {
      const k = (i - 1) >> 1
      if (heap[k].fill <= p.fill) break
      heap[i] = heap[k]
      i = k
    }
    heap[i] = p
  }
  function pop() {
    const top = heap[0],
      tail = heap.pop()
    if (heap.length) {
      let i = 0
      while (2 * i + 1 < heap.length) {
        let child = 2 * i + 1
        if (child + 1 < heap.length && heap[child + 1].fill < heap[child].fill) child++
        if (tail.fill <= heap[child].fill) break
        heap[i] = heap[child]
        i = child
      }
      heap[i] = tail
    }
    return top
  }
  const ordered = []
  for (const p of points) {
    p.fill = Infinity
    p.out = null
    p.rank = -1
    p.flux = 0.12 + 0.88 * max(0, p.ny)
    if (p.ny < -0.32 || p.y < 0.005) {
      p.fill = p.potential
      push(p)
    }
  }
  function flood() {
    while (heap.length) {
      const p = pop()
      p.rank = ordered.length
      ordered.push(p)
      for (const { q } of p.links)
        if (!Number.isFinite(q.fill)) {
          q.fill = max(q.potential, p.fill)
          q.out = p
          push(q)
        }
    }
  }
  flood()
  // Open or disconnected mesh components drain to their own low point.
  if (ordered.length !== points.length) {
    for (const p of [...points].sort((a, b) => a.potential - b.potential))
      if (p.rank < 0) {
        p.fill = p.potential
        push(p)
        flood()
      }
  }
  for (const p of ordered) {
    let best = 0
    if (p.ny >= -0.32)
      for (const { q, d } of p.links) {
        if (q.rank >= p.rank) continue
        const slope = (p.fill - q.fill) / d
        if (slope > best) {
          best = slope
          p.out = q
        }
      }
    p.basin = smooth(0.00012, 0.0048, p.fill - p.potential) * smooth(0.28, 0.82, p.ny)
    const down = p.out
    // Travel time to the outlet is continuous across confluences. Slow
    // down on gentle slopes, and in the water held back by a depression.
    p.distance = down
      ? down.distance + sqrt(d2(p, down)) * (1 + 0.9 * (1 - clamp(best)) + 0.67 * p.basin)
      : 0
  }
  for (let i = ordered.length - 1; i >= 0; i--) {
    const p = ordered[i]
    if (p.out) p.out.flux += p.flux
  }
  return ordered
}

// Keep the strongest separated channels where the surface turns steep.
// These coordinates are in the exact same local space as the glTF loader.
function outlets(points, x0, z0) {
  const ranked = points.filter((p) => p.out && p.flow > 0.17 && p.ny < 0.67 && p.ny > -0.03)
  const weight = (p) => p.flow * (1 - 0.85 * abs(p.ny - 0.21))
  ranked.sort((a, b) => weight(b) - weight(a))
  const lips = []
  for (const p of ranked) {
    if (lips.some((q) => d2(p, q) < 0.036 ** 2)) continue
    lips.push(p)
  }
  return lips.map((p) =>
    [p.x - x0, p.y, p.z - z0, Math.atan2(p.nz, p.nx), p.flow, p.distance].map((v) => +v.toFixed(5)),
  )
}
const mouths = {}
async function bake(name, size, atlas) {
  // The shell occupies only part of the source shell set's chart. Sample
  // it more finely offline so adjacent triangles connect across UV seams.
  const scale = name === 'whelk' ? 2 : 1
  size *= scale
  const { pix, x0, z0 } = await scan(name, size),
    { points, visit } = graph(pix)
  drainage(points)
  let n = 0,
    paths = 0,
    sinks = 0,
    joins = 0
  const data = Buffer.alloc(size * size * 3),
    valid = new Uint8Array(size * size)
  for (const p of points) {
    // A trickle widens as upstream flow converges. Store a continuous
    // phase pair so mipmapping never introduces a wrap line.
    p.flow = smooth(8, 68, p.flux) * (0.77 + 0.23 * smooth(45, 215, p.flux)) * smooth(-0.32, 0.04, p.ny)
    const phase = (2 * Math.PI * p.distance) / 0.164
    p.cx = p.flow * cos(phase)
    p.cy = p.flow * sin(phase)
    p.var = 2 * (0.00315 + 0.00155 * smooth(10, 175, p.flux)) ** 2
    if (p.out && p.flow > 0.1) p.out.inlets = (p.out.inlets || 0) + 1
  }
  mouths[name] = outlets(points, x0, z0)
  for (const p of points) if (p.inlets > 1) joins++
  for (let i = 0; i < pix.length; i++) {
    const p = pix[i]
    if (!p) continue
    n++
    let wt = 0,
      pool = 0,
      x = 0,
      y = 0
    visit(p, (q, d) => {
      const w = exp(-d / 0.000057)
      wt += w
      pool += w * max(q.basin, 0.71 * max(0, q.valley) * smooth(0.38, 0.93, q.ny))
      if (!q.flow) return
      const k = exp(-d / q.var)
      x += k * q.cx
      y += k * q.cy
    })
    const g = 1 / max(0.94, hypot(x, y))
    const hollow = clamp((1.42 * pool) / max(0.001, wt))
    if (hollow > 0.23) sinks++
    if (hypot(x, y) * g > 0.36) paths++
    const at = i * 3
    data[at] = Math.round(255 * hollow)
    data[at + 1] = Math.round(128 + 126 * g * x)
    data[at + 2] = Math.round(128 + 126 * g * y)
    valid[i] = 1
  }
  // Bleed the UV borders for trilinear filtering, including the smaller LOD.
  for (let i = 0; i < size * size; i++) if (!valid[i]) data[3 * i + 1] = data[3 * i + 2] = 128
  for (let round = 1; round <= 6; round++) {
    const fill = []
    for (let i = 0; i < size * size; i++) {
      if (valid[i]) continue
      for (const k of [i - 1, i + 1, i - size, i + size]) {
        if (!valid[k] || (i % size === 0 && k === i - 1) || (i % size === size - 1 && k === i + 1))
          continue
        fill.push(i, k)
        break
      }
    }
    for (let j = 0; j < fill.length; j += 2) {
      const i = fill[j],
        k = fill[j + 1]
      for (let c = 0; c < 3; c++) data[3 * i + c] = data[3 * k + c]
      valid[i] = 1
    }
  }
  // Route each object separately before combining its padded UV islands.
  if (atlas) {
    const width = size / scale
    const image = scale === 1 ? data : await sharp(data, { raw: { width: size, height: size, channels: 3 } })
      .resize(width).raw().toBuffer()
    for (let y = 0; y < width; y++) for (let x = 0; x < width; x++) {
      if (!valid[(y * size + x) * scale]) continue
      const k = (x + y * width) * 3
      atlas.set(image.subarray(k, k + 3), k)
    }
  }
  const baked = atlas ? null : await sharp(data, { raw: { width: size, height: size, channels: 3 } })
    .blur(0.79)
    .png({ compressionLevel: 9 })
    .toBuffer()
  if (baked) await writeFile(root + name + '-runoff.png', baked)
  const report = {
    name,
    size,
    points: points.length,
    texels: n,
    paths,
    sinks,
    joins,
    lips: mouths[name].length,
    ...(baked ? { bytes: baked.length } : { atlas: strand.material }),
  }
  console.log(report)
  return report
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const reports = []
  const size = strand.size
  const atlas = Buffer.alloc(size * size * 3, Buffer.from([0, 128, 128]))
  for (const [name, asset] of Object.entries(wetAssets))
    reports.push(await bake(name, asset.size, asset.beach ? atlas : null))
  const packed = await sharp(atlas, { raw: { width: size, height: size, channels: 3 } })
    .blur(.79).png({ compressionLevel: 9 }).toFile(root + 'strand-runoff.png')
  reports.push({ name: 'strand', size, bytes: packed.size })
  await writeFile(
    'src/rock-outlets.js',
    '// Generated by tools/rock-drainage.mjs. Local x, y, z, outward angle, channel strength, travel distance.\nexport const outlets = ' +
      JSON.stringify(mouths, null, 0) +
      '\n',
  )
  await mkdir('docs/runoff', { recursive: true })
  await writeFile('docs/runoff/scan.json', JSON.stringify(reports, null, 2))
}
