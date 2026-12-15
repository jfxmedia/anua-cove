// Original reverse-print camp shirt. Bake pigment, weave and sun wear
// offline, keeping the fitted normal maps and a single material per garment.
import sharp from 'sharp'
import { readFileSync } from 'node:fs'

const { sin, cos, floor } = Math
let seed = 7359
const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
const n = 1024
let art = '<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024">'
art += '<rect width="1024" height="1024" fill="#244960"/>'
const group = (x, y, rot, s) => `<g transform="translate(${x} ${y}) rotate(${rot}) scale(${s})">`

// Arched coconut fronds. Each pinna has a tapered, slightly split end.
function frond(x, y, a, scale, dye) {
  art += group(x, y, a, scale) + `<g fill="${dye}">`
  for (let i = 0; i < 16; i++) {
    const t = i / 16,
      dx = 131 * t,
      dy = 43 * t * t
    for (const side of [-1, 1]) {
      const w = (20 + 28 * sin(t * 3.14)) * (1 - 0.7 * t ** 3) * side
      const l = 16 + 23 * t + 9 * random()
      art +=
        group(dx, dy, 31 * t, 1) +
        `<path d="M0,0 Q8,${0.74 * w} ${l},${w} L${l * 0.61},${w * 0.66} L${l + 4},${w * 1.01} Q15,${w * 0.65} 4,0Z"/></g>`
    }
  }
  art += '<path d="M-19 -1 Q74 -8 143 49 Q82 -2 -19 2Z"/></g></g>'
}

function hibiscus(x, y, rotation, scale, light) {
  const dye = light ? '#efe0b2' : '#dc7659',
    dark = light ? '#ac6c4f' : '#983e39'
  art += group(x, y, rotation, scale)
  for (let j = 0; j < 5; j++) {
    art += group(0, 0, 72 * j + 7 * random(), 0.84 + 0.22 * random())
    art += `<path fill="${dye}" d="M0 3 C-25 -6 -38 -25 -27 -37 Q-30 -46 -17 -45 Q-14 -53 -6 -50 Q3 -57 9 -49 Q24 -53 23 -38 C37 -25 10 -5 0 3Z"/>`
    art += `<path fill="${dark}" d="M0 0Q-8 -18 -13 -20L-7 -15L-9 -26L-3 -17L1 -30L2 -18L8 -23L5 -14L11 -18L2 0Z"/>`
    for (let k = -2; k <= 2; k++)
      art += `<path d="M0 -2 Q${k * 5} -22 ${k * 11 - 4} ${-46 + 2 * k * k}" fill="none" stroke="${dark}" stroke-width="1" opacity=".52"/>`
    art += '</g>'
  }
  art += '<path stroke="#efbb73" stroke-width="3" fill="none" d="M0 1 Q21 -9 33 -30"/>'
  for (let j = 0; j < 10; j++)
    art += `<circle cx="${28 + 13 * random()}" cy="${-32 + 11 * random()}" r="1.8" fill="#f5cf7f"/>`
  art += '</g>'
}

// Split banana leaves, drawn in two inks with a pale midrib and fine
// secondary veins. Keep gaps between torn blades visible after mipmapping.
function banana(x, y, a, size) {
  art += group(x, y, a, size)
  art +=
    '<path fill="#224c50" stroke="#77968a" stroke-width="1.3" d="M0 0 Q-26 -10 -27 -40 L-13 -48 L-29 -45 Q-34 -80 -5 -105 Q-2 -73 1 -61 L2 -96 Q26 -74 26 -48 L12 -42 L26 -43 Q23 -16 0 0Z"/>'
  art +=
    '<path fill="#508679" d="M0 0 Q1 -62 -6 -103 Q-2 -72 2 -65 L2 -96 Q26 -74 26 -48 L12 -42 L26 -43 Q23 -16 0 0Z"/>'
  for (let j = 0; j < 12; j++) {
    const t = j / 12,
      w = 25 * Math.pow(sin(t * 3.14), 0.64)
    art += `<path d="M${-w - 1} ${-6 - 86 * t} Q-2 ${9 - 86 * t} 0 ${7 - 86 * t} L${w} ${-10 - 86 * t}" stroke="#adc095" opacity=".53" stroke-width=".9" fill="none"/>`
  }
  art += '<path d="M1 24 Q3 -53 -5 -101 Q0 -37 -1 20Z" fill="#b9bb89"/></g>'
}

// A small keel-billed toucan perched on a curved branch. The satin dark
// back, ochre throat and tipped bill are readable even at game distance.
function toucan(x, y, a, size) {
  art += group(x, y, a, size)
  art += '<path d="M-66 51 Q-33 23 50 43 Q8 40 -22 43Z" fill="#dbc694"/>'
  art +=
    '<path fill="#132f3a" stroke="#a1b599" stroke-width="1.3" d="M-28 15 Q-39 43 -52 67 Q-40 69 -35 63 L-28 59 L-13 23Z"/>'
  art +=
    '<path fill="#152f38" stroke="#c6c197" stroke-width="1.2" d="M-38 36 Q-32 7 -24 -8 C-21 -47 8 -52 18 -29 L16 -3 Q24 28 -8 35 L-21 34Z"/>'
  art +=
    '<path fill="#e9ce89" d="M-6 -22 Q0 -33 9 -32 L15 -14 Q15 -1 19 7 Q12 17 4 15 C-10 10 3 -7 -6 -22Z"/>'
  art += '<path fill="#c86948" d="M4 14 Q13 15 18 7 Q16 17 8 20Z M-31 32 L-16 29 L-21 38 L-34 41Z"/>'
  art +=
    '<path fill="#d2b663" stroke="#152e34" stroke-width="1.5" d="M11 -35 Q65 -40 63 -4 Q46 -13 16 -12Z"/>'
  art += '<path fill="#c36146" d="M48 -29 Q61 -23 63 -4 L48 -10 Q54 -17 48 -29Z"/>'
  art += '<path fill="none" stroke="#293f3f" stroke-width="1.3" d="M15 -19 Q44 -23 61 -10"/>'
  art +=
    '<circle cx="1" cy="-26" r="5.6" fill="#b1c3a5"/><circle cx="2" cy="-26" r="3.5" fill="#172b37"/><circle cy="-27" cx="3" r="1" fill="white"/>'
  for (let j = 0; j < 7; j++)
    art += `<path fill="none" stroke="#689184" stroke-width="1.3" d="M${-23 + j * 2} ${-7 + j} Q${-8 + j} ${8 + j} ${-34 + j * 2} ${30 + j * 0.22}"/>`
  art +=
    '<path d="M-4 29 l-4 11 l7 -3 M7 25 l-5 15 l5 -1" fill="none" stroke="#d5ad73" stroke-width="3"/></g>'
}

function turtle(x, y, a, size) {
  art += group(x, y, a, size)
  art +=
    '<g stroke="#c1bc91" stroke-width="2.4" fill="#244b4b"><path d="M-18 -26 Q-60 -22 -54 30 Q-36 4 -20 6Z M18 -26 Q60 -22 54 30 Q36 4 20 6Z M-11 14 Q-37 44 -27 47 L0 35 L27 47 Q37 44 11 14Z"/><ellipse cy="-34" rx="10" ry="17"/><ellipse rx="26" ry="35" fill="#69826d"/><path d="M-13 -11 L0 -20 L13 -11 L13 10 L0 19 L-13 10 Z M0 -20 V-35 M0 19 V35 M-13 -11 L-23 -16 M-13 10 L-23 16 M13 -11 L23 -16 M13 10 L23 16"/></g>'
  art +=
    '<path stroke="#dbceaa" fill="none" stroke-width="2" d="M-19 -21 Q-44 -13 -47 8 M19 -21 Q44 -13 47 8 M-6 -37 L0 -31 L6 -37"/></g>'
}

const buds = []
for (let j = -1; j < 16; j++)
  for (let i = -1; i < 14; i++) {
    const x = 88 * i + 28 * (j % 2) + random() * 53,
      y = 73 * j + random() * 52
    const a = random() * 360
    frond(x, y, a, 0.61 + random() * 0.27, '#163542')
    buds.push({ x, y, a })
  }
for (const { x, y, a } of buds) {
  if (random() > 0.38) banana(x, y, a + 69, 0.52 + 0.49 * random())
  else frond(x, y, a + 76, 0.67 + random() * 0.33, '#557d75')
}
for (const [i, { x, y, a }] of buds.entries()) {
  if (i % 4 !== 0) frond(x, y, a + 151, 0.37 + random() * 0.23, random() > 0.41 ? '#83a693' : '#4b8885')
  if (random() > 0.28) hibiscus(x, y, a, 0.24 + random() * 0.27, random() > 0.46)
  if (i % 3 === 0)
    for (let k = 0; k < 4; k++) {
      const t = k * 1.95
      hibiscus(x + cos(t) * 21, y + sin(t) * 17, a + t * 55, 0.097 + 0.064 * random(), true)
    }
}
// Place the wildlife upright on the two main UV islands. Stagger
// additional motifs around the sleeves and along the lower panels.
for (const [x, y, a, s] of [
  [353, 707, 83, 0.84],
  [193, 826, 103, 0.76],
  [100, 600, 76, 0.66],
  [264, 151, -92, 0.8],
  [421, 373, -103, 0.72],
  [61, 370, -82, 0.71],
  [739, 531, -26, 0.83],
  [849, 169, 38, 0.8],
])
  toucan(x, y, a, s)
for (const [x, y, a, s] of [
  [402, 884, 47, 0.51],
  [226, 643, 139, 0.47],
  [98, 751, 48, 0.55],
  [195, 362, -112, 0.5],
  [422, 181, -56, 0.56],
  [630, 691, 42, 0.68],
  [792, 897, -31, 0.56],
  [747, 314, 67, 0.54],
])
  turtle(x, y, a, s)

// Front opening on the fitted chest island. Faded seams run either
// side of small coconut buttons with two holes and a crossing thread.
art += '<path d="M214 242 H551 M214 265 H551" fill="none" stroke="#163d43" stroke-width="3"/>'
art +=
  '<path d="M214 244 H551 M214 263 H551" fill="none" stroke="#b6b79b" stroke-width="1" stroke-dasharray="3 2"/>'
for (const x of [254, 346, 438, 530]) {
  art +=
    group(x, 254, 20, 1) +
    '<circle r="7.4" cx="1" cy="1" fill="#272424"/><circle r="6.5" fill="#b68759"/><circle r="5.1" fill="#72513c"/><circle r="1.4" cx="-2" fill="#241910"/><circle r="1.4" cx="2" fill="#241910"/><path stroke="#d8c4a4" stroke-width="1" d="M-2 0 H2"/></g>'
}
art += '</svg>'

// The cargo atlas mirrors the back panels. Draft a matching pair of
// patch pockets in this space, including the rolled top and worn stitches.
// The taper follows the change in spacing of the UV rows down the thigh.
function pocket(x, y) {
  if (y < 138 || y > 231 || x < 134 || x > 221) return 1
  const v = y - 153 - 0.059 * (x - 172) - 0.45 * sin(0.18 * x)
  const u = x - 173 - 0.202 * v - 0.48 * sin(y * 0.13)
  const edge = Math.min(27 - 0.055 * v - Math.abs(u), 67 - v - 0.56 * Math.abs(u), v)
  if (edge < -5) return 1
  const band = (d, w) => Math.exp(-((d / w) ** 2))
  const seam = band(edge - 1.8, 0.59) * (0.5 + 0.5 * cos(2.65 * (u + v)))
  const lip = band(v - 4, 0.95) * band(Math.max(0, Math.abs(u) - 25), 1.3)
  return (
    1 -
    0.225 * band(edge + 0.6, 1.24) +
    0.111 * band(edge - 1.1, 0.8) +
    0.19 * seam -
    0.126 * lip -
    (edge > 0 ? 0.052 + 0.018 * cos(u * 0.25 - v * 0.14) : 0)
  )
}

const shirt = process.argv[2] === 'shirt'
const side = shirt ? n : 512
const cloth = await sharp(readFileSync(0)).resize(side).removeAlpha().raw().toBuffer()
const pigment = shirt ? await sharp(Buffer.from(art)).removeAlpha().raw().toBuffer() : null
const bytes = Buffer.alloc(side * side * 3)
for (let y = 0; y < side; y++)
  for (let x = 0; x < side; x++) {
    const base = 3 * (x + side * y)
    const wear = sin(0.063 * x + sin(y * 0.06)) + cos(0.054 * y + 3 * sin(x * 0.016))
    const grain = 5 * (random() - 0.5) + 1.7 * sin(x * 2.8) + 1.7 * cos(y * 3.1)
    const twill = shirt ? 1 : pocket(x, y)
    const fade = 0.093 + 0.026 * wear + 0.088 * random() ** 4
    for (let c = 0; c < 3; c++) {
      const v = cloth[base + c]
      const color = shirt
        ? v < 70
          ? [81, 58, 37][c]
          : pigment[base + c] * (0.28 + v / 201)
        : [123, 106, 80][c] * twill * Math.pow(v / 34, 0.87)
      bytes[base + c] = Math.min(
        255,
        Math.max(0, color * (1 - fade) + [202, 193, 161][c] * fade + grain),
      )
    }
  }
await sharp(bytes, { raw: { width: side, height: side, channels: 3 } })
  .webp({ quality: 86 })
  .toFile('public/assets/' + process.argv[2] + '.webp')
