// Sample the actual spring triangles before visibility reorganizes their
// indices. Only the positions and local growth conditions ship to the game.
import { writeFile } from 'node:fs/promises'
import sharp from 'sharp'
import { Vector3 } from 'three'
import { rng, smooth } from '../src/coast.js'
import { tufaGeometry } from '../src/falls-geology.js'
import { ledgeFront, ledgeHeight, sprayHitsRock } from '../src/falls-rock.js'
import { falls } from '../src/jungle-creek.js'

const { abs, floor, max, min, round } = Math
const random = rng(172919)
async function tile(file, size) {
  const { data, info } = await sharp('public/assets/' + file).resize(size).raw().toBuffer({ resolveWithObject: true })
  return (x, y, c) => {
    const i = floor((x - floor(x)) * size), j = floor((y - floor(y)) * size)
    return data[(i + j * size) * info.channels + c] / 255
  }
}

// Filter over a shoot base rather than accepting individual bright tips.
// Approximate the rock shader's pore and canopy terms at this scale.
const broad = await tile('falls-moss.webp', 256), tip = await tile('falls-moss.webp', 64)
const grit = await tile('foam.png', 512)
function density(p, n, { x: path, y: cleft, z: seed }) {
  const x = p.x - 14, y = p.y - falls.y, z = p.z - falls.z
  const u = .29 * (.62 * x + .86 * z) + seed
  const v = .29 * (.92 * y - .25 * x + .16 * z) + seed
  const a = grit(u, v, 0) - .5, b = grit(u, v, 3) - .5
  const i = n.x ** 4, j = n.y ** 4, k = n.z ** 4
  function tri(map, scale, dx, dy, dz, channel) {
    const r = x * scale + seed + dx, s = y * scale + seed + dy, t = z * scale + seed + dz
    return (i * map(t, s, channel) + j * map(r, t, channel) + k * map(r, s, channel)) / (i + j + k)
  }
  const clump = tri(broad, 1.51, .16 * a, .16 * b, .16 * a, 1)
  const shoots = tri(tip, 1 / .128, .09 * clump, -.12 * clump, .11 * clump, 0)
  const lobes = clump + .25 * (a + .34 * b)
  const bank = abs(z) + .13 * (.5 - lobes)
  const side = smooth(.11, .38, abs(z) + .11 * cleft + .09 * (lobes - .5))
  const reach = 1 - smooth(.83, 1.26, bank + .19 * max(0, y - 1.28))
  const above = smooth(.045, .21, y) * (1 - smooth(1.57, 1.92, y))
  const splash = side * reach * above * smooth(-.68, -.12, n.y)
  const shelter = min(1, .75 * cleft + .35 * max(0, n.y) + .15)
  const scour = smooth(.35, .82, path - .15 * cleft)
  return (1 - scour) * splash * smooth(.72, .99, .72 * lobes + .28 * shoots + .21 * shelter + .30 * splash)
}

const { index, attributes: { position, shade, normal } } = tufaGeometry()
const a = new Vector3(), b = new Vector3(), c = new Vector3(), cross = new Vector3()
const p = new Vector3(), n = new Vector3(), rock = new Vector3(), sample = new Vector3()
const bytes = []
for (let i = 0; i < index.count; i += 3) {
  const ia = index.getX(i), ib = index.getX(i + 1), ic = index.getX(i + 2)
  a.fromBufferAttribute(position, ia)
  b.fromBufferAttribute(position, ib).sub(a)
  c.fromBufferAttribute(position, ic).sub(a)
  const area = cross.crossVectors(b, c).length() / 2
  if (!area || cross.normalize().y < -.55) continue
  // Sample by area so short triangles at a joint do not produce dense seams.
  const count = floor(area * 4900 + random())
  for (let j = 0; j < count; j++) {
    const r = Math.sqrt(random()), u = random() * r, v = r - u
    p.copy(a).addScaledVector(b, u).addScaledVector(c, v)
    if (p.y < .60 || p.y > 2.32 || p.x > 15.35 || abs(p.z - falls.z) > 1.2) continue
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
    if (cover < .38) continue
    // Prefer the projecting lip and adjacent wall over the flat interior.
    let edge = 0
    for (let stage = 0; stage < 2; stage++) {
      const x = ledgeFront(stage, p.z), y = ledgeHeight(stage, x, p.z)
      edge = max(edge, 1 - smooth(.014, .105, Math.hypot(p.x - x, p.y - y)))
    }
    if (random() > cover * (.34 + .66 * edge + .21 * rock.y)) continue
    sample.copy(p).addScaledVector(n, .004)
    if (sprayHitsRock(sample.x, sample.y, sample.z)) continue
    // 12 bytes per root. Local coordinates in 1/20000 m increments,
    // signed unit normal biased by 127, lip exposure, vigour and seed.
    for (const val of [p.x - 13, p.y, p.z - 20.5]) {
      const fixed = round(val * 20000)
      if (!(fixed >= 0 && fixed <= 65535)) throw Error('Moss outside the spring')
      bytes.push(fixed & 255, fixed >> 8)
    }
    bytes.push(round(127 * n.x) + 127, round(127 * n.y) + 127, round(127 * n.z) + 127,
      round(255 * edge), round(255 * cover), floor(256 * random()))
  }
}
await writeFile('public/assets/moss-roots.bin', Buffer.from(bytes))
console.log(bytes.length / 12, 'spring moss roots')
