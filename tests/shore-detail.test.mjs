import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three'
import { grid as seaGrid } from '../src/geometry.js'
import { seaAxes, waterTile, seaColumn, seaGrid as directSeaGrid, seaImpacts } from '../src/water.js'
import { land, inset } from '../src/coast.js'
import { falls, pool } from '../src/jungle-creek.js'
import { shoreHeightCache, shoreWindowMotion } from '../src/shore-window.js'
import { shoreMesh } from '../src/shore-mesh.js'
import { StoneProfile } from '../src/rock-contact.js'
import { tileIndex } from '../src/visibility.js'
import { poolWeight } from '../src/tide-pool.js'
import { shoreWindow } from '../src/wave-layout.js'

test('distant limestone displaces the same moving bed across tile boundaries on both profiles', () => {
  const geometry = new T.BoxGeometry(.75, .4, .75)
  const pose = new T.Matrix4().makeTranslation(640, 0, -48)
  const results = []
  for (const ppm of [16, 24]) {
    const rocks = new StoneProfile(ppm)
    rocks.captureCoast(geometry, pose)
    assert.equal(rocks.coast.size, 4)
    assert(!rocks.bytes.some(Boolean))
    assert.equal(rocks.at(640.5, -48), null)
    const peaks = new Float32Array(1)
    for (const x of [639.9375, 640.0625]) {
      for (const z of [-48.0625, -47.9375]) {
        const height = rocks.bedAt(x, z, .125, -.1, peaks, 0)
        assert(Math.abs(height - .2) < .002)
        assert(Math.abs(peaks[0] - .3) < .002)
        assert.equal(rocks.at(x, z)[1], height)
        results.push(height)
      }
    }
    assert.equal(rocks.bedAt(650, -48, .125, -.1, peaks, 0), -.1)
    assert.equal(peaks[0], 0)
  }
  assert.equal(new Set(results).size, 1)
})

test('sea draw packs active impacts in slot order without moving wakes or plume clocks', () => {
  const ages = [0.8, 0.12, -0.01, 0.58, 2.53, 1.9, 0.21]
  const hits = ages.map((age, i) => new T.Vector4(i, i + 1, 12 - age, 1))
  const plumes = hits.map((e, i) => new T.Vector4(i + 3, i + 4, i === 5 ? 0 : 1, e.z))
  const saved = JSON.stringify([hits, plumes])
  const draw = seaImpacts(hits, plumes)
  const check = (slots) => {
    const count = draw.clouds[0].w
    assert.equal(count, slots.length)
    assert.deepEqual(draw.active.slice(0, count), slots.map((i) => hits[i]))
    assert(draw.active.slice(count).every((e) => e.z === -10))
    for (const [j, i] of slots.entries()) {
      assert.deepEqual(draw.clouds[j].toArray().slice(0, 3), plumes[i].toArray().slice(0, 3))
    }
  }
  check([])
  draw.select(12, 0, false)
  check([1, 6])
  draw.select(12, 1, false)
  check([1, 3, 6])
  draw.select(12, 0, true)
  check([0, 1, 3, 6])
  draw.select(16, 1, true)
  check([])
  assert.equal(JSON.stringify([hits, plumes]), saved)
  for (const hit of hits) hit.z = 15.9
  draw.select(16, 0, false)
  check([0, 1, 2, 3, 4, 5, 6])
  for (const hit of hits) hit.z = -10
  draw.select(0, 1, true)
  check([])
})

test('sea impact expiry uses the same rounded clock and strict limits as the shader', () => {
  const hits = [0, 0.34, 0.78, 2.52, 2.65, 3, -0.1].map((age) => new T.Vector4(0, 0, -age, 1))
  const draw = seaImpacts(hits, hits.map(() => new T.Vector4(0, 0, 1, 0)))
  for (const [glow, particles, count] of [[0, false, 1], [1, false, 2], [1, true, 3]]) {
    draw.select(0, glow, particles)
    assert.equal(draw.clouds[0].w, count)
  }
  // At ten hours the f32 event clocks straddle the wake cutoff.
  hits[2].z = 36000 - 0.3401
  hits[3].z = 36000 - 0.3419
  draw.select(36000, 0, false)
  assert.equal(draw.clouds[0].w, 1)
  assert.equal(draw.active[0], hits[2])
})

test('the feeder ends at the brink without a vertical pane over the falling strands', () => {
  for (const compact of [false, true]) {
    const axes = seaAxes(compact)
    const i = axes.xs.indexOf(falls.x)
    const xs = axes.xs.slice(i - 2, i + 2)
    const zs = axes.zs.filter(z => Math.abs(z - falls.z) < falls.width / 2)
    assert(xs.length === 4 && zs.length > 2)
    const { index } = directSeaGrid(xs, zs)
    const triangles = [0, 0, 0]
    for (let t = 0; t < index.count; t += 3) {
      const a = index.getX(t) % 4, b = index.getX(t + 1) % 4, c = index.getX(t + 2) % 4
      triangles[Math.min(a, b, c)]++
    }
    const full = 2 * (zs.length - 1)
    assert.deepEqual(triangles, [full, 0, full])
  }
})

test('direct ocean buffers match the reference mesh with the extended stream in both full and compact islands', () => {
  for (const compact of [false, true]) {
    const { xs, zs } = seaAxes(compact)
    const original = seaGrid(xs, zs, () => 0, waterTile)
    const vertices = original.attributes.position
    const bed = original.attributes.normal
    for (let k = 0; k < vertices.count; k++) {
      bed.setXYZ(k, 0, land(vertices.getX(k), vertices.getZ(k)), 0)
      vertices.setY(k, (k % xs.length + 3 - Math.floor(k / xs.length) % 3) % 3)
    }
    for (let j = 1; j < zs.length - 1; j++) {
      for (let i = 1; i < xs.length - 1; i++) {
        const k = j * xs.length + i
        bed.setX(k, (bed.getY(k + 1) - bed.getY(k - 1)) / (xs[i + 1] - xs[i - 1]))
        bed.setZ(k, (bed.getY(k + xs.length) - bed.getY(k - xs.length)) / (zs[j + 1] - zs[j - 1]))
      }
    }
    const direct = directSeaGrid(xs, zs)
    const bytes = array => Buffer.from(array.buffer, array.byteOffset, array.byteLength)
    assert(!direct.attributes.normal)
    assert.equal(direct.index.array.constructor, original.index.array.constructor)
    assert(bytes(direct.index.array).equals(bytes(original.index.array)))
    assert(bytes(direct.attributes.position.array).equals(bytes(vertices.array)))
    assert(bytes(direct.attributes.bedProfile.array).equals(bytes(bed.array)))
  }
})

test('the local solve tracks real water from the berm on opposing shores and sleeps inland', () => {
  let moved = 0
  const roaming = {
    bounds: { ...shoreWindow },
    move(left, south) {
      Object.assign(this.bounds, { left, south })
      moved++
    },
    reset() {},
    advance: () => true,
  }
  const s = { w: 0, h: 0, cells: [], pages: 0, roaming, surfOrigin: new T.Vector2() }
  const window = shoreWindowMotion(s)
  for (const [x, z, px, pz] of [
    [44, -18, 44, -14.66],
    [-41.41, 20, -37, 20],
    [0, 64.83, 0, 60],
    [56.17, -12.06, 48, -6.5],
    [0, 64.83, 0, 54], // Still visible from eleven metres up the beach.
    [30, -21.73, 30, -17],
    [61, -6.63, 61, -6.63],
    [22, 81.77, 22, 81.77],
    [100, -7.52, 100, -7.52],
    [340, -79.76, 340, -79.76],
    [440, -194, 440, -194],
    [539.654, -111, 539, -111],
    [624.78, 19, 624, 19],
    [609.322, 75, 610, 75],
    [581.574, 100, 582, 100],
    [564.982, 122, 564, 122],
    [574.196, 212, 574, 212],
  ]) {
    assert(Math.abs(land(x, z)) < 0.02)
    assert(window.advance({ x: px, z: pz }, 1))
    assert.equal(poolWeight(x, z, roaming.bounds), 1)
    const before = moved
    window.advance({ x: px, z: pz, yaw: Math.PI }, 1.05)
    assert.equal(moved, before)
  }
  // Crossing the western edge keeps both basins active on their
  // respective sides of the boundary.
  assert(window.advance({ x: -10.5, z: 0 }, 1.1))
  assert.equal(roaming.bounds.left + shoreWindow.width, -11.25)
  for (const p of [
    { x: 0, z: 30 },
    pool, // The submerged bed crosses zero only within fresh water.
    { x: 0, z: 0 },
    { x: 42.54, z: 20 }, // The former waterline now lies well inside the divide.
    { x: 60, z: 50 },
    { x: 458, z: 160 },
    { x: 900, z: -300 },
  ]) {
    window.advance(p, 2)
    assert.equal(s.windowActive, false)
  }
})

test('a thin ledge between sample centres displaces only its share of a moving cell', () => {
  const stone = new StoneProfile(24, true)
  const box = new T.BoxGeometry(0.035, 0.2, 0.25)
  const x = 44.0625,
    z = -17.9375
  stone.capture(box, new T.Matrix4().makeTranslation(x + 1 / 24, 0, z))
  assert.equal(stone.at(x, z), null)
  const peak = new Float32Array(1)
  const y = stone.bedAt(x, z, 0.125, -0.05, peak, 0)
  assert(Math.abs(y) < 0.002)
  assert(Math.abs(peak[0] - 0.15) < 0.002)
  assert.equal(stone.bedAt(x - 0.125, z, 0.125, -0.05, peak, 0), -0.05)
  assert.equal(peak[0], 0)
})

test('local refinement leaves a watertight boundary and reuses the mesh on camera turns', () => {
  for (const columns of [18, 78]) {
    const grid = new T.PlaneGeometry(6, 6, columns, 18).rotateX(-Math.PI / 2).translate(44, 0, -18)
    const p = grid.attributes.position
    const bed = grid.attributes.normal
    for (let i = 0; i < p.count; i++) bed.setXYZ(i, 0, land(p.getX(i), p.getZ(i)), 0)
    grid.setAttribute('bedProfile', bed)
    const detail = shoreMesh(grid, undefined, columns + 1)
    const tiles = tileIndex(grid, 1, (box, indices, start, n) => {
      detail.register(box, indices, start, n)
      return box
    })
    const eye = { intersectsBox: () => true }
    const origin = { x: 43.25, y: -21.75 }
    const base = tiles.select(detail.select(eye, origin))
    assert(detail.mesh.visible)
    const fine = detail.mesh.geometry
    const boundary = new Map()
    let area = 0
    for (const g of [base, fine]) {
      const points = g.attributes.position
      const ids = g.index.array
      for (let j = 0; j < g.drawRange.count; j += 3) {
        const [a, b, c] = ids.subarray(j, j + 3)
        if (g === fine) {
          const labels = [a, b, c].map((id) => points.getY(id))
          assert.deepEqual(labels.sort(), [0, 1, 2])
        }
        const size =
          (points.getZ(b) - points.getZ(a)) * (points.getX(c) - points.getX(a)) -
          (points.getX(b) - points.getX(a)) * (points.getZ(c) - points.getZ(a))
        assert(size > 0)
        area += size / 2
        for (const [a, b] of [
          [ids[j], ids[j + 1]],
          [ids[j + 1], ids[j + 2]],
          [ids[j + 2], ids[j]],
        ]) {
          const ax = points.getX(a),
            az = points.getZ(a),
            bx = points.getX(b),
            bz = points.getZ(b)
          if ((ax === bx && (ax === 41 || ax === 47)) || (az === bz && (az === -21 || az === -15)))
            continue
          const key = [ax + ',' + az, bx + ',' + bz].sort().join('/')
          boundary.set(key, (boundary.get(key) || 0) + 1)
        }
      }
    }
    assert(Math.abs(area - 36) < 1e-5)
    for (const count of boundary.values()) assert.equal(count, 2)
    const version = fine.index.version
    detail.select({ intersectsBox: () => false }, origin)
    assert(!detail.mesh.visible)
    detail.select(eye, origin)
    assert.equal(fine.index.version, version)
    const triangles = fine.drawRange.count
    detail.select(eye, origin, null, false)
    assert.equal(fine.drawRange.count, triangles)
    assert.equal(fine.index.version, version + 1)
    detail.select(eye, origin, null, true)
    assert.equal(fine.drawRange.count, triangles)
    assert.equal(fine.index.version, version + 2)
    assert.equal(tiles.select(detail.select(eye, null)).drawRange.count, columns * 18 * 6)
  }
})

test('nearby sand gets curved subcells without cracks, even when the lens crosses a tile', () => {
  const axis = Array.from({ length: 81 }, (_, i) => (i - 40) * 0.075)
  const g = seaGrid(axis, axis, () => 0)
  const { position, normal } = g.attributes
  const bed = (x, z) => 0.04 * (x * x + z * z) - 0.07
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), z = position.getZ(i)
    normal.setXYZ(i, 0.08 * x, bed(x, z), 0.08 * z)
  }
  g.setAttribute('bedProfile', normal)
  const detail = shoreMesh(g, undefined, axis.length)
  const tiles = tileIndex(g, 2.2, (box, ...args) => {
    detail.register(box, ...args)
    return box
  }, null, 192, seaColumn)
  const all = { intersectsBox: () => true }
  const fine = detail.mesh.geometry
  function draw(x, y = 1) {
    return tiles.select(detail.select(all, null, { x, y, z: 0 }))
  }
  for (const x of [0, 0.51]) {
    const base = draw(x)
    assert(detail.mesh.visible)
    assert(fine.drawRange.count < 6 * 16384)
    const edges = new Set()
    let shortest = Infinity
    for (const mesh of [base, fine]) {
      const p = mesh.attributes.position
      const indices = mesh.index.array
      for (let j = 0; j < mesh.drawRange.count; j++) {
        const i = indices[j], k = indices[j % 3 === 2 ? j - 2 : j + 1]
        const a = p.getX(i), b = p.getZ(i), c = p.getX(k), d = p.getZ(k)
        assert(Math.abs(mesh.attributes.bedProfile.getY(i) - bed(a, b)) < 1e-6)
        if ((a === c && Math.abs(a) === 3) || (b === d && Math.abs(b) === 3)) continue
        shortest = Math.min(shortest, Math.hypot(a - c, b - d))
        if (!edges.delete([c, d, a, b].join())) edges.add([a, b, c, d].join())
      }
    }
    assert.equal(edges.size, 0)
    assert(shortest > 0 && shortest < 0.026)
    const version = fine.index.version
    draw(x + 0.1)
    assert.equal(fine.index.version, version)
  }
  assert.equal(draw(0, 10).drawRange.count, 6 * 80 * 80)
  assert(!detail.mesh.visible)
})

test('turning trims only offscreen ends of the refined sea index buffer', () => {
  const { xs, zs } = seaAxes(false)
  const x = xs.filter(v => v >= -21 && v <= 1)
  const z = zs.filter(v => v >= -10 && v <= 5)
  const g = directSeaGrid(x, z)
  const detail = shoreMesh(g, undefined, x.length)
  const fine = detail.mesh.geometry
  const tiles = tileIndex(g, 2.2, (box, ...args) => {
    box.min.y = -1.1
    box.max.y = 1.1
    detail.register(box, ...args)
    return box
  }, new T.Mesh(g), 192, seaColumn, true)
  const all = { intersectsBox: () => true }
  const eye = new T.PerspectiveCamera(85, 809 / 1465, .035, 425)
  const view = new T.Frustum(), box = new T.Box3(), point = new T.Vector3()
  for (const [x, z, yaw, pitch, origin] of [
    [-2.68, .85, -.53, -.35, null],
    [-11.83, -1.56, -1.093, -.745, { x: -18.75, y: -5.75 }],
  ]) {
    eye.position.set(x, land(x, z) + 1.62, z)
    for (const wire of [false, true]) {
      const select = f => detail.select(f, origin, eye.position, wire)
      select(all)
      assert(detail.mesh.visible)
      const n = fine.drawRange.count, version = fine.index.version
      const ids = fine.index.array.slice(0, n)
      for (const turn of [0, Math.PI]) {
        eye.rotation.set(pitch, yaw + turn, 0, 'YXZ')
        eye.updateMatrixWorld()
        view.setFromProjectionMatrix(new T.Matrix4().multiplyMatrices(eye.projectionMatrix, eye.matrixWorldInverse))
        tiles.select(select(view))
        const { start, count } = fine.drawRange
        assert(detail.mesh.visible && count > 0 && count < n)
        assert.equal(start % 3 + count % 3, 0)
        assert(start >= 0 && start + count <= n)
        // Reconstruct the swept prism for every omitted triangle from the
        // final positions, including any duplicates created for wire labels.
        for (let i = 0; i < n; i += 3) {
          if (i >= start && i < start + count) continue
          box.makeEmpty()
          for (let j = i; j < i + 3; j++)
            box.expandByPoint(point.fromBufferAttribute(fine.attributes.position, ids[j]))
          box.min.y = -1.4
          box.max.y = 1.4
          assert(!view.intersectsBox(box))
        }
      }
      select(all)
      assert.deepEqual(fine.drawRange, { start: 0, count: n })
      assert.equal(fine.index.version, version)
      assert.deepEqual(fine.index.array.subarray(0, n), ids)
    }
  }
  // A failed rebuild (no edges in the wet band) must restore the base grid.
  const fallback = detail.select(all, null, { x: -2.3, y: 1, z: -6 }, false)
  assert(!detail.mesh.visible)
  assert.equal(tiles.select(fallback).drawRange.count, g.index.count)
})

test('the runoff keeps both the coarse headland and the nearby wet edge refined', () => {
  const { xs, zs } = seaAxes(false)
  const x = xs.filter(a => a >= -20 && a <= -9)
  const z = zs.filter(a => a >= -7 && a <= 3)
  const g = seaGrid(x, z, () => 0)
  const { normal, position } = g.attributes
  for (let i = 0; i < normal.count; i++)
    normal.setXYZ(i, 0, land(position.getX(i), position.getZ(i)), 0)
  g.setAttribute('bedProfile', normal)
  const detail = shoreMesh(g, undefined, x.length)
  tileIndex(g, 2.2, (box, ...args) => {
    detail.register(box, ...args)
    return box
  }, null, 192, seaColumn)
  const all = { intersectsBox: () => true }
  const originalX = new Set(x.map(Math.fround)), originalZ = new Set(z.map(Math.fround))
  const lens = { x: -11.83, y: 1.65, z: -1.56 }
  const patch = { x: -18.75, y: -5.75 }
  for (const origin of [null, patch, null]) {
    detail.select(all, origin, lens)
    assert(detail.mesh.visible)
    const fine = detail.mesh.geometry
    const p = fine.attributes.position
    let near = false, far = false
    for (let j = 0; j < fine.drawRange.count; j++) {
      const i = fine.index.array[j]
      if (originalX.has(p.getX(i)) && originalZ.has(p.getZ(i))) continue
      near ||= Math.hypot(p.getX(i) - lens.x, p.getZ(i) - lens.z) < 1
      far ||= p.getX(i) < -17
    }
    assert(near)
    assert.equal(far, !!origin)
  }
})

test('the same moving solve refines long ocean spans without seams or changing the distant grid', () => {
  const eye = { intersectsBox: () => true }
  const { xs, zs } = seaAxes(false)
  function crop(axis, centre) {
    return axis.slice(
      axis.findIndex((a) => a > centre - 11) - 3,
      axis.findIndex((a) => a > centre + 11) + 3,
    )
  }
  // Long east-west strips, long north-south strips and a 10 x 32 m cell.
  for (const [x, z] of [
    [61, -6.5],
    [22, 81.5],
    [600, -219.5],
  ]) {
    const u = crop(xs, x),
      v = crop(zs, z)
    const g = seaGrid(u, v, () => 0)
    g.setAttribute('bedProfile', g.attributes.normal)
    const detail = shoreMesh(g, undefined, u.length)
    const tiles = tileIndex(
      g,
      2.2,
      (box, indices, start, n) => {
        detail.register(box, indices, start, n)
        return box
      },
      null,
      192,
      seaColumn,
    )
    const origin = { x: x - shoreWindow.width / 2, y: z - shoreWindow.span / 2 }
    const base = tiles.select(detail.select(eye, origin))
    assert(detail.mesh.visible)
    const fine = detail.mesh.geometry
    const edges = new Map()
    let area = 0,
      samples = 0
    for (const surface of [base, fine]) {
      const pos = surface.attributes.position
      const ids = surface.index.array
      const key = (i) => pos.getX(i) + ',' + pos.getZ(i)
      for (let j = 0; j < surface.drawRange.count; j += 3) {
        const a = ids[j],
          b = ids[j + 1],
          c = ids[j + 2]
        const ax = pos.getX(a),
          az = pos.getZ(a)
        const size = (pos.getZ(b) - az) * (pos.getX(c) - ax) - (pos.getX(b) - ax) * (pos.getZ(c) - az)
        assert(size > 0)
        area += size / 2
        for (let k = 0; k < 3; k++) {
          const m = ids[j + k],
            n = ids[j + ((k + 1) % 3)]
          const mx = pos.getX(m),
            mz = pos.getZ(m),
            nx = pos.getX(n),
            nz = pos.getZ(n)
          // A transition directly from the solver to a 10 m face can
          // leave a sharp diagonal even when the shared edge is intact.
          const radius = Math.max(Math.abs(mx - Math.round(x)), Math.abs(mz - Math.round(z)))
          if (radius < 4.85) assert(Math.max(Math.abs(mx - nx), Math.abs(mz - nz)) <= 0.3751)
          if (Math.abs(mx - x) < 3.5 && Math.abs(mz - z) < 3.5) {
            assert.equal(surface, fine)
            assert(Math.max(Math.abs(mx - nx), Math.abs(mz - nz)) <= 0.1251)
            assert.equal(surface.attributes.bedProfile.getY(m), Math.fround(land(mx, mz)))
            samples++
          }
          if (
            (mx === nx && (mx === Math.fround(u[0]) || mx === Math.fround(u.at(-1)))) ||
            (mz === nz && (mz === Math.fround(v[0]) || mz === Math.fround(v.at(-1))))
          )
            continue
          const reverse = key(n) + '/' + key(m)
          if (!edges.delete(reverse)) edges.set(key(m) + '/' + key(n), true)
        }
      }
    }
    assert(samples > 3000)
    assert.equal(edges.size, 0)
    assert(
      Math.abs(
        area - (Math.fround(u.at(-1)) - Math.fround(u[0])) * (Math.fround(v.at(-1)) - Math.fround(v[0])),
      ) < 0.00001,
    )
    const version = fine.index.version
    detail.select(eye, { x: origin.x + 0.25, y: origin.y + 0.25 })
    assert.equal(fine.index.version, version)
    assert.equal(
      tiles.select(detail.select(eye, null)).drawRange.count,
      (u.length - 1) * (v.length - 1) * 6,
    )
  }
})

test('hierarchical sea tile rejection keeps exact resident spans and refinements at the reported beach and outer coasts', () => {
  const { xs, zs } = seaAxes(false)
  const source = seaGrid(xs, zs, () => 0, (x, z) =>
    z <= 5 || (z <= 19 && x > 1.8 && x < 12.9) || inset(x, z) < 8)
  const { position, normal } = source.attributes
  for (let i = 0; i < position.count; i++) {
    normal.setXYZ(i, 0, land(position.getX(i), position.getZ(i)), 0)
    position.setY(i, (i % xs.length + 3 - Math.floor(i / xs.length) % 3) % 3)
  }
  source.setAttribute('bedProfile', normal)
  source.deleteAttribute('normal')
  function setup(grouped) {
    const g = source.clone(), mesh = new T.Mesh(g), detail = shoreMesh(g, undefined, xs.length)
    const tiles = tileIndex(g, 2.2, (box, ...args) => {
      box.min.y = -1.1
      box.max.y = 1.1
      detail.register(box, ...args)
      return box
    }, mesh, 192, seaColumn, grouped)
    return { g, mesh, detail, tiles }
  }
  const baseline = setup(false), grouped = setup(true)
  const camera = new T.PerspectiveCamera(84, 360 / 650, .035, 425)
  const f = new T.Frustum()
  function select(s, origin, all = false) {
    let calls = 0
    const view = {
      intersectsBox(box) {
        calls++
        return all || f.intersectsBox(box)
      },
    }
    const volume = s.detail.select(view, origin, camera.position, false)
    s.tiles.select(volume)
    const { g, mesh, detail } = s
    return {
      calls,
      spans: [
        ...mesh._multiDrawStarts.subarray(0, mesh._multiDrawCount),
        ...mesh._multiDrawCounts.subarray(0, mesh._multiDrawCount),
      ],
      count: g.drawRange.count,
      refined: detail.mesh.visible ? detail.mesh.geometry.drawRange.count : 0,
    }
  }
  let oldChecks = 0, newChecks = 0
  const poses = [
    [-5.83, 2.27, -.888, -.292], [-3.8, 1.3, .31, -.81],
    [-4, 1, .3, -.8], [-11.83, -1.56, -1.093, -.745],
    [11.58, -.52, .16, -.82], [-2.3, -6, -.25, -1.02],
    [0, -14, 0, .05], [-42, 17, 1.3, -.5], [44, -17.5, -.12, -.3],
    [0, 65, Math.PI, -.35], [600, -219.5, 1.1, -.4], [-5.83, 2.27, -.888, -.292],
  ]
  for (const [x, z, yaw, pitch] of poses) {
    camera.position.set(x, land(x, z) + 1.62, z)
    camera.rotation.set(pitch, yaw, 0, 'YXZ')
    camera.updateMatrixWorld()
    f.setFromProjectionMatrix(new T.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse))
    const origin = Math.abs(x) > 17 || z > 20 ? { x: x - 3.75, y: z - 3.75 } : null
    const a = select(baseline, origin), b = select(grouped, origin)
    assert.deepEqual(a.spans, b.spans)
    assert.equal(a.count, b.count)
    assert.equal(a.refined, b.refined)
    oldChecks += a.calls
    newChecks += b.calls
  }
  assert(newChecks < oldChecks * .3, 'skip offscreen groups before individual tile checks')
  // Startup and unrestricted render views must still include every span.
  const a = select(baseline, null, true), b = select(grouped, null, true)
  assert.deepEqual(a.spans, b.spans)
  assert.equal(a.count, b.count)
  assert.equal(a.refined, b.refined)
})

test('shore searches reuse exact world heights across walking, reversals and distant jumps', () => {
  let calls = 0
  const sample = shoreHeightCache((x, z) => { calls++; return land(x,z) })
  const read = (x, z, radius) => {
    const begin = calls
    for (let j = -radius; j <= radius; j++) for (let i = -radius; i <= radius; i++)
      assert.equal(sample(x+i, z+j), land(x+i,z+j))
    return calls - begin
  }
  assert.equal(read(600,-219,16),1089)
  assert.equal(read(600,-219,14),0)
  assert.equal(read(601,-219,16),33)
  assert.equal(read(601,-220,16),33)
  assert.equal(read(600,-219,16),65)
  assert.equal(read(-600,-219,16),1089)
  assert.equal(read(-599,-219,16),33)
  assert.equal(read(600,-219,16),1089)
})
