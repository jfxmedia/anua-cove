// Run this same file on both revisions. Count actual plant origins before
// view-dependent culling. Occupancy is the share of 8 m cells with roots,
// not percent leaf area. Trail comparisons and geographic regions overlap.
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { assets, geology, terrain, scenery } from '../src/geometry.js'
import { placements, land } from '../src/coast.js'
import { creekAt } from '../src/jungle-creek.js'
import { cliffX, exposure } from '../src/headland.js'
import { nearestTrail } from '../src/mountain.js'
import { sunlight } from '../src/clearings.js'
import { Swash } from '../src/swash.js'
import { BrushField } from '../src/brush.js'
import { plant } from '../src/vegetation.js'
import { groundCover } from '../src/understory.js'
import { easternForest } from '../src/eastern-forest.js'
import { ridgeTrees } from '../src/ridge-trees.js'
import { floorCell } from '../src/trail-floor.js'

T.TextureLoader.prototype.loadAsync = async () => new T.Texture()
GLTFLoader.prototype.loadAsync = async function (path) {
  if (path.endsWith('traveler.glb')) return { scene: null }
  const b = await readFile(join('public', path))
  return this.parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), '')
}
const world = new T.Scene()
const env = scenery(world, { multisample: { value: true } }, await assets(() => {}), new Swash(), [], false)
env.brush = new BrushField()
const home = placements()
terrain(env)
geology(env, home.rocks)
const westernPlants = plant(env, home.palms)
groundCover(env)
env.flush()
const west = world.children.length
const crowns = []
const stamp = (x, z) => crowns.push([x, z])
const east = easternForest(env, stamp)
ridgeTrees(env, stamp)

// One square metre per dry land sample. Reuse its mask for every rooted
// layer, so both the area and occupancy denominators match at boundaries.
const rows = new Map()
const mask = new Map()
const key = (x, z, size) => Math.floor(x / size) + 1024 * Math.floor(z / size) + 512
const grids = [3, 7].map(size => ({ size, cells: new Set() }))
function group(name) {
  if (!rows.has(name)) rows.set(name, { m2: 0, cells: new Set(), trees: [], understory: [], floor: [] })
  return rows.get(name)
}
for (let z = -239.5; z < 396; z++) for (let x = -79.5; x < 720; x++) {
  const y = land(x, z)
  const bank = creekAt(x, z)?.bank
  if (y < 0.45 || bank < 0.14) continue
  const region = bank < 3.5 ? 'creekBank'
    : x < 48 && z < 62 ? 'westernCove'
    : y >= 98 ? 'crest'
    : cliffX(z) - x < 12 && exposure(z) > 0.5 ? 'limestone'
    : y < 3.2 ? 'backshore'
    : sunlight(x, z) > 0.68 ? 'clearings'
    : 'interior'
  const bins = [group('island'), group(nearestTrail(x, z) ? 'trailWithin6m' : 'offTrail'), group(region)]
  mask.set(key(x, z, 1), bins)
  for (const bin of bins) {
    bin.m2++
    bin.cells.add(key(x, z, 8))
  }
  for (const grid of grids) grid.cells.add(key(x, z, grid.size))
}
function record(layer, x, z) {
  const bins = mask.get(key(x, z, 1))
  if (bins) for (const bin of bins) bin[layer].push(key(x, z, 8))
}

// Eastern mature tree and ridge crown submissions, western broadleaf
// stems at least 5 m tall, and tall palms excluding branch colliders.
for (const [x, z] of crowns) record('trees', x, z)
for (const o of env.colliders)
  if (o.kind === 'palm' && o.bottom == null && o.top - land(o.x, o.z) >= 4) record('trees', o.x, o.z)
for (const [index, mesh] of world.children.entries()) {
  const { name, geometry, material } = mesh
  if (mesh.isInstancedMesh) {
    const tree = index < west && (name === 'tree' || name === 'tree-lo')
    if (!tree && (!material.defines.SOFT || material.defines.BLOOM)) continue
    const matrix = new T.Matrix4()
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, matrix)
      const m = matrix.elements
      if (!tree || m[5] >= 5) record(tree ? 'trees' : 'understory', m[12], m[14])
    }
  }
  // Each shoot shares a pivot. The six palm fronds share a root. Exclude
  // suspended vines from the sapling batch and all distant substitutes.
  if (!['Sapling stems', 'Forest seedlings', 'Understory palms'].includes(name)) continue
  const h = geometry.attributes.hinge
  for (let i = 0; i < h.count; i++) {
    const x = h.getX(i), z = h.getZ(i)
    if (i && x === h.getX(i - 1) && z === h.getZ(i - 1)) continue
    if (name === 'Understory palms' || h.getY(i) < land(x, z) + 0.5) record('understory', x, z)
  }
}

// Visit each close-detail cell exactly once, including sites away from
// every playable route. Exclude fallen leaves and woody debris.
for (const { size, cells } of grids) for (const k of cells) {
  const row = Math.floor(k / 1024), col = k - 1024 * row - 512
  for (const { id, matrix } of floorCell(env.floorPatches, col, row, size === 7)) {
    if (!/^(leaf|drift|stick|chip)/.test(id)) record('floor', matrix.elements[12], matrix.elements[14])
  }
}
const summary = {}
for (const [name, bin] of rows) {
  const row = summary[name] = { m2: bin.m2, cells: bin.cells.size }
  for (const layer of ['trees', 'understory', 'floor']) {
    const sites = bin[layer]
    row[layer] = {
      roots: sites.length,
      perHa: +(10000 * sites.length / bin.m2).toFixed(1),
      occupiedPct: +(100 * new Set(sites).size / bin.cells.size).toFixed(1),
    }
  }
}
const barkGardens = [westernPlants, east, east.habitat].filter(Boolean)
const total = key => barkGardens.reduce((sum, sample) => sum + (sample[key] ?? 0), 0)
console.log(JSON.stringify({
  orchids: total('orchids'), orchidFlowers: total('orchidFlowers'),
  summary, matureEast: east.trees, originalShore: east.shore,
  additions: east.habitat ?? null, hinges: env.brush.hinges.length - 1,
}, null, 2))
