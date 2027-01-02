// Sample the actual spring triangles before visibility reorganizes their
// indices. Only the positions and local growth conditions ship to the game.
import { writeFile } from 'node:fs/promises'
import sharp from 'sharp'
import { Vector3, MathUtils } from 'three'
import { land, rng, smooth } from '../src/coast.js'
import { islandLayout, layout } from '../src/probe-layout.js'
import { tufaGeometry } from '../src/falls-geology.js'
import { ledgeFront, ledgeHeight, sprayHitsRock } from '../src/falls-rock.js'
import { falls } from '../src/jungle-creek.js'

const { abs, floor, max, min, round } = Math
const { lerp } = MathUtils
const random = rng(172919)
async function tile(file, size) {
  const { data, info } = await sharp('public/assets/' + file).resize(size).raw().toBuffer({ resolveWithObject: true })
  return (x, y, c) => {
    const i = floor((x - floor(x)) * size), j = floor((y - floor(y)) * size)
    return data[(i + j * size) * info.channels + c] / 255
  }
}

// Match incidentLight at the spring: the wall crosses the edge of the
// local canopy bake. The wider island probes cover the far bank.
async function skyField(file, { nx, nz, ny, origin, pitch }) {
  const light = await sharp('public/assets/' + file).extractChannel(0).raw().toBuffer()
  return (p, n, fallback) => {
    const cell = (x, count) => max(0, min(count - 1, x / pitch))
    const x = cell(p.x + .17 * n.x - origin[0], nx)
    const z = cell(p.z + .17 * n.z - origin[1], nz)
    const y = cell(p.y + .17 * n.y - origin[2], ny)
    const ix = min(nx - 2, floor(x)), iz = min(nz - 2, floor(z)), iy = min(ny - 2, floor(y))
    const index = ix + 2 * nx * (iz + nz * iy)
    const along = i => lerp(light[i], light[i + 1], x - ix)
    const row = i => lerp(along(i), along(i + 2 * nx), z - iz)
    const sky = lerp(row(index), row(index + 2 * nx * nz), y - iy) / 255
    if (fallback === undefined) return sky
    const edge = max(abs((2 * x + 1) / nx - 1), abs((2 * z + 1) / nz - 1))
    return lerp(sky, fallback, smooth(.82, 1, edge))
  }
}
const island = await skyField('island-light.png', islandLayout)
const canopy = await skyField('light.png', layout)

// Filter over a shoot base rather than accepting individual bright tips.
// Match mossCover; approximate sub-millimetre grain and normal relief.
const broad = await tile('falls-moss.webp', 256), tip = await tile('falls-moss.webp', 64)
const grit = await tile('foam.png', 512)
function density(p, n, { x: path, y: cleft, z: seed }) {
  const x = p.x - 14, y = p.y - falls.y, z = p.z - falls.z
  const u = .29 * (.62 * x + .86 * z) + seed
  const v = .29 * (.92 * y - .25 * x + .16 * z) + seed
  const a = grit(u, v, 0) - .5, b = grit(u, v, 3) - .5
  const i = n.x ** 4, j = n.y ** 4, k = n.z ** 4
  function tri(map, scale, rise, dx, dy, dz, channel) {
    const r = x * scale + seed + dx, s = y * rise + seed + dy, t = z * scale + seed + dz
    return (i * map(t, s, channel) + j * map(r, t, channel) + k * map(r, s, channel)) / (i + j + k)
  }
  const clump = tri(broad, 1.05, .78, .16 * a, .16 * b, .16 * a, 1)
  const shoots = tri(tip, 1 / .128, 1 / .128, .09 * clump, -.12 * clump, .11 * clump, 0)
  const lobes = clump + .25 * (a + .34 * b)
  const sky = canopy(p, n, island(p, n))
  const pocket = min(1, .78 * cleft + .24 * max(0, n.y) + .27 * (1 - sky))
  const margin = abs(z) + .19 * (.5 - lobes) - .22 * pocket
  const side = smooth(.12, .37, abs(z) + .08 * cleft + .11 * (lobes - .5))
  const reach = 1 - smooth(.65, 1.25, margin + .26 * max(0, y - 1.28))
  const toe = .13 * (1 - smooth(.38, .84, abs(z))) * (1 - pocket)
  const above = smooth(.075, .22, y - toe) * (1 - smooth(1.55, 1.89, y))
  const splash = side * reach * above * smooth(-.68, -.12, n.y)
  const scour = smooth(.26, .65, path - .10 * cleft)
  return (1 - scour) * splash * smooth(.74, .98, .80 * lobes + .16 * shoots + .28 * pocket + .33 * splash)
}

// Roots compete across triangle boundaries, including the two sides of
// a thin crease. Keep the grid much finer than a colony so siblings can
// grow together without several tufts erupting from the same point.
const cells = new Map(), spacing = .005
function crowded(p) {
  const key = floor(p.x / spacing) + 1024 * floor(p.z / spacing) + 1024 ** 2 * floor(p.y / spacing)
  for (let x = -1; x <= 1; x++) for (let z = -1; z <= 1; z++) for (let y = -1; y <= 1; y++) {
    const bin = cells.get(key + x + z * 1024 + y * 1024 ** 2)
    if (bin?.some(q => p.distanceToSquared(q) < spacing ** 2)) return true
  }
  if (!cells.has(key)) cells.set(key, [])
  cells.get(key).push(p.clone())
  return false
}

// A short overhead probe catches wet pockets formed by *adjacent*
// blocks, including joints absent from the per-block crease attribute.
function rockAt(distance, lift = 0) {
  sample.copy(p).addScaledVector(n, distance)
  return sprayHitsRock(sample.x, sample.y + lift, sample.z)
}

const { index, attributes: { position, shade, normal } } = tufaGeometry()
const a = new Vector3(), b = new Vector3(), c = new Vector3(), cross = new Vector3()
const p = new Vector3(), n = new Vector3(), rock = new Vector3(), sample = new Vector3()
const packed = new Vector3()
const bytes = []
for (let i = 0; i < index.count; i += 3) {
  const ia = index.getX(i), ib = index.getX(i + 1), ic = index.getX(i + 2)
  a.fromBufferAttribute(position, ia)
  b.fromBufferAttribute(position, ib).sub(a)
  c.fromBufferAttribute(position, ic).sub(a)
  const area = cross.crossVectors(b, c).length() / 2
  if (!area || cross.normalize().y < -.55) continue
  // Sample by area so short triangles at a joint do not produce dense seams.
  const count = floor(area * 5400 + random())
  for (let j = 0; j < count; j++) {
    const r = Math.sqrt(random()), u = random() * r, v = r - u
    p.copy(a).addScaledVector(b, u).addScaledVector(c, v)
    const bank = abs(p.z - falls.z)
    if (p.y < .60 || p.y > 2.32 || p.x > 15.35 || bank > 1.4 || bank <= .105) continue
    function interpolate(attr, out) {
      return out.fromBufferAttribute(attr, ia).multiplyScalar(1 - r)
        .addScaledVector(sample.fromBufferAttribute(attr, ib), u)
        .addScaledVector(sample.fromBufferAttribute(attr, ic), v)
    }
    interpolate(shade, rock)
    if (rock.x > .57) continue
    interpolate(normal, n).normalize()
    if (n.dot(cross) < .45) n.copy(cross)
    const cover = density(p, n, rock)
    if (cover < .34 || p.y < land(p.x, p.z) + .003) continue
    // Prefer the projecting lip and adjacent wall over the flat interior.
    let edge = 0
    for (let stage = 0; stage < 2; stage++) {
      const x = ledgeFront(stage, p.z), y = ledgeHeight(stage, x, p.z)
      edge = max(edge, 1 - smooth(.014, .105, Math.hypot(p.x - x, p.y - y)))
    }
    const nook = rockAt(.020, .048) ? .37 : 0
    if (random() > cover ** 3 * (.29 + 1.3 * edge + .35 * rock.y + nook)) continue
    // Check decoded positions and directions, including longer shoots.
    p.multiplyScalar(20000).round().divideScalar(20000)
    packed.copy(n).multiplyScalar(127).round()
    n.copy(packed).normalize()
    if (rockAt(.004) || rockAt(.014) || rockAt(.020) || rockAt(.036) || crowded(p)) continue
    // 12 bytes per root. Local coordinates in 1/20000 m increments,
    // signed unit normal biased by 127, lip exposure, vigour and seed.
    for (const val of [p.x - 13, p.y, p.z - 20.5]) {
      const fixed = round(val * 20000)
      if (!(fixed >= 0 && fixed <= 65535)) throw Error('Moss outside the spring')
      bytes.push(fixed & 255, fixed >> 8)
    }
    bytes.push(packed.x + 127, packed.y + 127, packed.z + 127,
      round(255 * edge), round(255 * cover), floor(256 * random()))
  }
}
await writeFile('public/assets/moss-roots.bin', Buffer.from(bytes))
console.log(bytes.length / 12, 'spring moss roots')
