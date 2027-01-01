import * as T from 'three'
import { contour, surface } from './sanderling-model.js'
import { sanderlingPlumage } from './sanderling-plumage.js'
import { birdBatches } from './bird-batches.js'
import { floorSample } from './trail-floor.js'

// Ocypode quadrata: ~50 mm across the carapace, sand-coloured with high
// black eyes and pale claws (SCDNR Atlantic Ghost Crab, D. Knott).
// The existing opaque rig format takes millimetres, linear pigment and
// negative gloss on eyes. Zero vane coordinates disable feather markings.
const straw = [.54, .404, .226], chalk = [.79, .715, .552], joint = [.31, .197, .083]
const tint = (c, f) => c.map(v => v * f)
function shell() {
  const g = surface()
  contour(g, [
    [-20, 0, 19, 19], [-17, 17, 12, 25], [-11, 22, 10, 29], [1, 24, 9, 30],
    [13, 25, 10, 27], [17, 21, 13, 26], [18, 0, 18, 18],
  ], 16, (c, z, j) => c < 0 ? chalk : tint(straw, .94 + .14 * Math.sin(4 * j + z)),
    .027, ([x, y, z]) => [x * (1.24 - .01 * Math.abs(x)), y, z])
  for (const side of [-1, 1]) {
    const stalk = ([x, y, h]) => [x + side * (11 + .09 * h), h, 15 - y]
    contour(g, [[22, 0, 0, 0], [25, 2.2, -2, 2], [36, 1.9, -2, 2], [38, 0, 0, 0]],
      6, () => chalk, .04, stalk)
    contour(g, [[33, 0, 0, 0], [35, 3, -3, 3], [39, 2.9, -3, 3], [41, 0, 0, 0]],
      8, () => [.013, .011, .009], -.93, stalk)
    // Elbow, broad palm and two separated, inward-curving fingers.
    const claw = ([x, y, z]) => [side * (z < 22 ? 18 + (z - 8) * .83 : 29.62 - (z - 22)) + x,
      16 + (y - 16) * (side > 0 ? 1 : .73), z]
    contour(g, [[8, 0, 16, 16], [15, 4, 13, 20], [22, 5, 10, 19], [26, 8, 7, 23],
      [31, 6, 8, 22], [35, 3.5, 10, 14], [41, 0, 13, 13]],
      8, (c, z) => z < 22 ? straw : chalk, .045, claw)
    contour(g, [[29, 0, 19, 19], [32, 3, 17, 22], [37, 2, 17, 20], [41, 0, 15, 15]],
      5, () => chalk, .045, claw)
  }
  return g.finish()
}

function leg() {
  const g = surface()
  // One instanced walking leg. The raised joints fan fore/aft;
  // each pointed dactyl reaches the plane 16 mm below the hip.
  contour(g, [[0, 0, 0, 0], [8, 2.9, 1, 8], [17, 2.4, 5, 11], [20, 2, 6, 10],
    [29, 1.7, -3, 2], [34, 1.2, -7, -4], [38, 0, -16, -16]],
    5, (c, x) => x === 20 || x === 34 ? joint : c > 0 ? straw : chalk, .02, ([z, y, x]) => [x, y, -z])
  return g.finish()
}

function aperture() {
  const g = surface()
  let prev = [g.vertex([0, 1.4, 0], [.009, .005, .002], 0)]
  // Dark, sloping throat and an asymmetric spoil lip. The real floor and
  // collider stay intact; this is an impression, not a tunnel in the mesh.
  for (const [r, h, c] of [[23, 1.8, [.022, .013, .007]], [31, 7, joint],
    [38, 8, [.67, .52, .32]], [54, -2, straw]]) {
    const ring = []
    for (let i = 0; i < 16; i++) {
      const a = Math.PI * i / 8, radius = r + 1.6 * Math.sin(i * 4)
      const rise = h > 2 ? h * (.76 + .35 * Math.cos(a) + .12 * Math.sin(7 * a)) : h
      ring.push(g.vertex([radius * Math.sin(a), rise, radius * Math.cos(a) * 1.1], c, 0))
    }
    g.stitch(prev, ring, true)
    prev = ring
  }
  return g.finish()
}

function spoor() {
  const g = surface()
  for (const sign of [-1, 1]) {
    for (let j = 0; j < 3; j++) {
      const x = sign * (5 + j * 4), z = sign * (11 + 8 * j)
      g.stitch([g.vertex([x, 1.1, z], [.15, .09, .04], 0)], [[-5, 0], [0, 2.3], [5, 0], [0, -2.3]]
        .map(([dx, dz]) => g.vertex([x + dx, 1.4, z + dz], joint, 0)), true)
    }
  }
  return g.finish()
}

const up = new T.Vector3(0, 1, 0)
export function crabBatches(world, u, patches, crabs) {
  const body = shell(), limb = leg(), hole = aperture(), print = spoor()
  const material = sanderlingPlumage(u, false), normal = new T.Vector3()
  function place(obj, site, yaw, scale) {
    const floor = floorSample(patches, site.x, site.z)
    obj.position.set(site.x, floor?.y ?? site.y, site.z)
    normal.set(-(floor?.slopeX ?? 0), 1, -(floor?.slopeZ ?? 0))
    obj.quaternion.setFromUnitVectors(up, normal.normalize())
    obj.rotateY(yaw)
    obj.scale.setScalar(scale)
  }
  const animals = [], marks = []
  for (const b of crabs) {
    const root = new T.Group(), carapace = new T.Mesh(body, material)
    carapace.name = 'carapace'
    root.add(carapace)
    const legs = Array.from({ length: 8 }, (_, i) => {
      const leg = new T.Mesh(limb, material)
      leg.name = 'walking legs'
      leg.rotation.y = (i < 4 ? 0 : Math.PI) + (1.5 - i % 4) * .38 * (i < 4 ? 1 : -1)
      leg.scale.x = i % 4 === 0 ? .79 : i % 4 === 3 ? .88 : 1
      root.add(leg)
      return leg
    })
    animals.push({ root, carapace, legs })
    const burrow = new T.Mesh(hole, material)
    burrow.name = 'burrow'
    place(burrow, b.home, b.id * 2.35, b.size)
    const sand = new T.Group()
    sand.add(burrow)
    const trail = b.tracks.map(() => {
      const mark = new T.Mesh(print, material)
      mark.name = 'toe marks'
      sand.add(mark)
      return mark
    })
    marks.push({ root: sand, trail })
  }
  const tone = crabs.map(b => .08 * Math.cos(2.5 * b.id))
  const moving = birdBatches(world, animals, material, null, 'Ghost crab', tone)
  const ground = new T.Group()
  const stationary = birdBatches(ground, marks, material, null, 'Ghost crab', tone)
  // Millimetre marks receive light but cast no shadows or mirror geometry.
  for (const mesh of ground.children) mesh.layers.set(0)
  world.add(ground)
  function draw(dirty) {
    for (const b of crabs) {
      const { root, carapace, legs } = animals[b.id]
      if (dirty) {
        const sand = marks[b.id]
        sand.root.visible = b.near
        if (b.near) {
          b.tracks.forEach((track, i) => {
            const mark = sand.trail[i]
            mark.visible = track.until > 0
            if (mark.visible) place(mark, track, track.yaw, track.scale)
          })
          sand.root.updateMatrixWorld(true)
        }
      }
      root.visible = b.near && b.mode !== 'hidden'
      if (!root.visible) continue
      place(root, b, b.yaw, b.size)
      root.position.y -= .05 * (1 - b.exposed)
      // Reverse the gait on retreat. Opposite legs lift in alternating
      // groups; use a full stride long enough to resolve at 30 Hz.
      const phase = b.s * 2 * Math.PI / .112
      const lift = Math.cos(phase), reach = Math.sin(phase)
      carapace.position.y = b.stride * .0018 * Math.sin(2 * phase)
      carapace.rotation.x = b.nod
      for (let i = 0; i < 8; i++) {
        const sign = i < 4 ? 1 : -1
        const swing = b.stride * sign * (i % 2 ? 1 : -1)
        legs[i].position.set(.017 * sign + .005 * swing * reach,
          .016 + .006 * Math.max(0, swing * lift), (i % 4 - 1.5) * .007)
      }
      root.updateMatrixWorld(true)
    }
    moving.draw(crabs)
    if (dirty) stationary.draw(crabs)
  }
  return { draw, hide() { moving.hide(); stationary.hide() } }
}
