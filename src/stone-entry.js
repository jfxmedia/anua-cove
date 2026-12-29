import * as T from 'three'
import { clamp } from './coast.js'
import { seaDefines } from './material-arrays.js'
import { cornerGLSL } from './water-layers.js'
import { waterShelterGLSL } from './reflection.js'
import { changedItems } from './dynamic-attributes.js'
import { entryFragment } from './entry-light.js'
import { advanceEntry, newEntry, sectors } from './entry-flow.js'
export { entryProfile } from './entry-flow.js'

const rows = 5, columns = sectors + 1, maxEntries = 3

// One draw for the connected parts of all live sheets. Stretch a strip
// from the moving waterline to each pair of neighbouring rim parcels.
// Broken links leave real gaps, including in the wireframe.
export function stoneEntry(waterScene, uniforms, swash) {
  const g = new T.BufferGeometry()
  const capacity = 2 * maxEntries * (rows + 1) * columns
  function attribute(name, size) {
    const a = new T.BufferAttribute(new Float32Array(capacity * size), size)
    g.setAttribute(name, a.setUsage(T.DynamicDrawUsage))
    return a
  }
  const position = attribute('position', 3), film = attribute('film', 3), uv = attribute('uv', 2)
  const index = new Uint16Array(2 * maxEntries * rows * sectors * 6)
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
    events.push(newEntry(x, swash.level(x, z, t), z, t, profile, ++serial * 0x9e3779b9))
  }
  function reset() {
    events.length = 0
    g.setDrawRange(0, 0)
    mesh.visible = false
  }
  function draw({ nodes, jet, phase }, energy, time) {
    for (const p of nodes) {
      if (!p.live) continue
      p.root = swash.level(p.bx, p.bz, time) - .002
      // A free edge can fly over a ledge. Do not stretch the film
      // between the two water levels when its foot crosses the lip.
      p.attached = Math.abs(p.root - p.base) < .45
    }
    for (let i = 0; i <= nodes.length; i++) {
      const p = nodes[i % nodes.length]
      if (!p.live || !p.attached) continue
      const next = nodes[(i + 1) % nodes.length]
      const base = p.root
      const rise = p.y - base
      const opacity = clamp(rise / .012) * Math.sqrt(p.mass) * clamp(1.5 * p.flux)
      const air = clamp(.17 + .44 * energy + .14 * p.strain)
      for (let j = 0; j <= rows; j++) {
        const k = v + i + j * columns, f = j / rows
        // Narrow the neck below the rolled lip. The direction reverses
        // with the free edge as a tongue of water turns back inwards.
        const bend = jet ? f * (1.8 - .8 * f) : f * (.43 + .57 * f)
        position.setXYZ(k, p.bx + bend * (p.x - p.bx), base + f * rise, p.bz + bend * (p.z - p.bz))
        uv.setXY(k, phase + i / nodes.length, f)
        const thin = clamp(p.strain * f + (1 - p.mass) * f * (1 - f))
        film.setXYZ(k, opacity * (1 - .39 * thin), air * (.84 - .5 * f + .46 * f ** 5), thin)
        if (!j || i === nodes.length || p.torn || !next.live || !next.attached) continue
        index[n++] = k - columns
        index[n++] = k - columns + 1
        index[n++] = k
        index[n++] = k - columns + 1
        index[n++] = k + 1
        index[n++] = k
      }
    }
    v += columns * (rows + 1)
  }
  function step(time, wake, emit) {
    if (!events.length) return
    v = n = 0
    for (let i = events.length - 1; i >= 0; i--) {
      const e = events[i]
      if (!advanceEntry(e, time, wake, emit)) events.splice(i, 1)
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
