import * as T from 'three'
import { clamp, smooth } from './coast.js'
import { seaDefines } from './material-arrays.js'
import { cornerGLSL } from './water-layers.js'
import { waterShelterGLSL } from './reflection.js'
import { changedItems } from './dynamic-attributes.js'
import { entryFragment } from './entry-light.js'
import { advanceEntry, newEntry, sectors } from './entry-flow.js'
export { entryProfile } from './entry-flow.js'

const rows = 5, columns = sectors * 3, maxEntries = 3

// Each rim node owns its centreline and two half strips. Adjacent edges
// coincide until the film tears. A cut leaves two free edges without
// disconnecting the water below it or losing an isolated finger.
export function stoneEntry(waterScene, uniforms, swash, pool) {
  const g = new T.BufferGeometry()
  const capacity = 2 * maxEntries * (rows + 1) * columns
  function attribute(name, size) {
    const a = new T.BufferAttribute(new Float32Array(capacity * size), size)
    g.setAttribute(name, a.setUsage(T.DynamicDrawUsage))
    return a
  }
  const position = attribute('position', 3), film = attribute('film', 3), uv = attribute('uv', 2)
  const index = new Uint16Array(2 * maxEntries * rows * sectors * 12)
  g.setIndex(new T.BufferAttribute(index, 1).setUsage(T.DynamicDrawUsage))
  g.setDrawRange(0, 0)
  const material = new T.ShaderMaterial({
    defines: seaDefines(uniforms),
    uniforms,
    transparent: true,
    side: T.DoubleSide,
    depthWrite: false,
    vertexShader: cornerGLSL + waterShelterGLSL + `
      attribute vec3 film;
      varying vec3 point, aeration, shelter;
      varying vec2 sheet;
      void main(){
        point=position;
        corner=cornerLabel(gl_VertexIndex,${columns});
        aeration=film;
        sheet=uv;
        shelter=waterShelter(point);
        gl_Position=projectionMatrix*viewMatrix*vec4(point,1.);
      }`,
    fragmentShader: entryFragment,
  })
  material.forceSinglePass = true
  const mesh = new T.Mesh(g, material)
  mesh.name = 'Stone entry'
  mesh.frustumCulled = mesh.visible = false
  mesh.renderOrder = 1
  waterScene.add(mesh)
  const events = []
  let serial = 0, v, n
  function start(x, z, t, profile) {
    if (events.length === maxEntries) events.shift()
    const e = newEntry(x, swash.level(x, z, t), z, t, profile, ++serial * 0x9e3779b9)
    e.pool = pool && swash.creek.inPool(x, z)
    events.push(e)
  }
  function reset() {
    events.length = 0
    pool?.reset()
    g.setDrawRange(0, 0)
    mesh.visible = false
  }
  function draw({ nodes, jet, phase, r }, energy, time) {
    const count = nodes.length
    for (let i = 0; i < count; i++) {
      const p = nodes[i]
      if (!p.live) continue
      const base = swash.level(p.bx, p.bz, time) - .002
      const rise = p.y - base
      // Never stretch a sheet between the two sides of a waterfall lip.
      p.attached = Math.abs(base - p.base) < .45 && rise > 0
      if (!p.attached) continue
      const opacity = clamp(rise / .012) * Math.sqrt(p.mass) * clamp(1.5 * p.flux)
      const air = clamp(.1 + .3 * energy + .18 * p.strain)
      for (let j = 0; j <= rows; j++) {
        const k = v + 3 * i + 1 + j * columns, f = j / rows
        const bend = jet ? f * (1.8 - .8 * f) : f * (.43 + .57 * f)
        position.setXYZ(k, p.bx + bend * (p.x - p.bx), base + f * rise, p.bz + bend * (p.z - p.bz))
        uv.setXY(k, phase + i / count, f)
        const thin = clamp(p.strain * f + (1 - p.film) * 2 * f * (1 - f))
        film.setXYZ(k, opacity * (1 - .39 * thin), air * (.84 - .5 * f + .46 * f ** 5), thin)
      }
    }
    for (let i = 0; i < count; i++) {
      const p = nodes[i]
      if (!p.live || !p.attached) continue
      for (const side of [-1, 1]) {
        const other = (i + count + side) % count, q = nodes[other]
        const joined = q.live && q.attached
        const opening = joined ? (side < 0 ? q : p).opening : 1
        for (let j = 0; j <= rows; j++) {
          const k = v + 3 * i + 1 + j * columns, f = j / rows
          const x = position.getX(k), y = position.getY(k), z = position.getZ(k)
          // Retract from the lip first. Keep a narrow wet neck and a
          // rounded end, including after both neighbours have landed.
          const cut = joined ? smooth(1 - opening, 1.18 - opening, f) : 1
          const width = side * Math.min(.004, Math.PI * r / count) *
            (.47 + .63 * (1 - f) + .53 * f ** 6) * Math.sqrt(p.mass)
          const share = joined ? .5 * (1 - cut) : 0
          const a = joined ? k + 3 * (other - i) : k
          position.setXYZ(k + side,
            x + (position.getX(a) - x) * share - p.dz * width * cut,
            y + (position.getY(a) - y) * share,
            z + (position.getZ(a) - z) * share + p.dx * width * cut)
          uv.setXY(k + side, phase + (i + side * .5) / count, f)
          film.setXYZ(k + side, film.getX(k) + (film.getX(a) - film.getX(k)) * share,
            film.getY(k) + (film.getY(a) - film.getY(k)) * share,
            film.getZ(k) + (film.getZ(a) - film.getZ(k)) * share)
          if (!j) continue
          const l = side < 0 ? k - 1 : k
          index[n++] = l - columns
          index[n++] = l - columns + 1
          index[n++] = l
          index[n++] = l - columns + 1
          index[n++] = l + 1
          index[n++] = l
        }
      }
    }
    v += columns * (rows + 1)
  }
  if (pool) swash.creek.entryStep = (time, strike) => {
    pool.begin(time, strike)
    for (let i = events.length - 1; i >= 0; i--) {
      const e = events[i]
      if (!e.pool || time < e.t) continue
      if (!advanceEntry(e, time, pool.wake, pool.launch, pool)) events.splice(i, 1)
    }
    pool.advance()
  }
  function step(time, wake, emit) {
    if (!events.length && !mesh.visible) return
    v = n = 0
    for (let i = events.length - 1; i >= 0; i--) {
      const e = events[i]
      if (time < e.t || (!e.pool && !advanceEntry(e, time, wake, emit))) events.splice(i, 1)
      else for (const sheet of e.sheets) draw(sheet, e.energy, time)
    }
    mesh.visible = n > 0
    g.setDrawRange(0, n)
    if (!n) return
    g.index.needsUpdate = true
    for (const attr of [position, film, uv]) changedItems(attr, v)
  }
  return { start, reset, step, mesh }
}
