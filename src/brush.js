import * as T from 'three'
import { clamp, land, smooth } from './coast.js'

// Static height for the morning ground mist. Leaf motion has its own sparse
// table, so it needn't upload a survey of the whole island on every frame.
export const brushGLSL = `
uniform sampler2D brushMap;
float forestFloor(vec2 p) {
 return 6.*textureLod(brushMap,(p+vec2(48.,34.))/vec2(96.,104.),0.).r-1.;
}
`

export const hingeSide = 384
const side = hingeSide
export const hingeGLSL = `
#if defined(FLEX) || defined(SOFT)
#ifdef PACKED_HINGE
attribute float packedHingeID;
#else
attribute vec4 hinge;
#endif
#ifdef SOFT
attribute float firstBlade;
#endif
uniform sampler2D rotations;
vec3 turnBlade(vec3 v, vec4 q) {
 return v+2.*cross(q.xyz,cross(q.xyz,v)+q.w*v);
}
float flexPlant(inout vec3 p, inout vec3 n) {
 #ifdef SOFT
 if(firstBlade==0.)return 0.;
 int slot=int(firstBlade+hinge.w);
 vec3 pivot=(instanceMatrix*vec4(hinge.xyz,1.)).xyz;
 #elif defined(PACKED_HINGE)
 int slot=int(abs(packedHingeID));
 #else
 int slot=int(hinge.w);
 vec3 pivot=hinge.xyz;
 #endif
 if(slot==0)return 0.;
 vec4 q=texelFetch(rotations,ivec2(slot%${side},slot/${side}),0);
 #ifdef PACKED_HINGE
 // Only positive slots have proven bit-exact rest-space arithmetic.
 // Negative slots keep the original subtract/add even at rest.
 if(packedHingeID>0. && all(equal(q.xyz,vec3(0.))))return float(slot);
 vec3 pivot=texelFetch(rotations,ivec2(slot%${side},slot/${side}+${side}),0).xyz;
 #endif
 p=pivot+turnBlade(p-pivot,q);
 n=turnBlade(n,q);
 return float(slot);
}
#endif
`

const key = (x, z) => x + 2048 * z
const V = T.Vector3
// Each stalk and blade share a pivot. Sample their actual arc once at plant
// time. Only the cells swept by the rig and hinges settling back are live.
export class BrushField {
  constructor(packedHinges = false) {
    this.packedHinges = packedHinges
    this.cells = new Map()
    this.hinges = [null]
    this.active = new Set()
    this.time = -1
    this.rig = []
    this.margin = 0
    this.data = new Float32Array(side * side * 4 * (packedHinges ? 2 : 1))
    this.rotations = new T.DataTexture(this.data, side, side * (packedHinges ? 2 : 1), T.RGBAFormat, T.FloatType)
    this.rotations.needsUpdate = true
    this.dirty = new Set()
    this.pivotDirty = new Set()
    this.rotations.onUpdate = () => {
      this.ready = true
      this.dirty.clear()
      this.pivotDirty.clear()
    }
    const w = 384,
      h = 416
    const data = new Uint8Array(w * h)
    for (let i = 0; i < w * h; i++) {
      data[i] = Math.round(
        255 * clamp((land(((i % w) + 0.5) / 4 - 48, (((i / w) | 0) + 0.5) / 4 - 34) + 1) / 6),
      )
    }
    this.texture = new T.DataTexture(data, w, h, T.RedFormat)
    this.texture.magFilter = this.texture.minFilter = T.LinearFilter
    this.texture.needsUpdate = true
  }
  register(x, y, z, compliance = 1) {
    const id = this.hinges.length
    if (id >= side * side) throw Error('Foliage hinge table full')
    this.hinges.push({
      id,
      pivot: new V(x, y, z),
      compliance,
      angle: new V(),
      speed: new V(),
      target: new V(),
      rotation: new T.Quaternion(),
      weight: 0,
    })
    this.data[id * 4 + 3] = 1
    if (this.packedHinges) {
      this.data.set([x, y, z, 0], (side * side + id) * 4)
      // A future streamed plant may register after startup. Its new
      // pivot and initial quaternion must be uploaded together.
      if (this.ready) {
        this.dirty.add(id)
        this.pivotDirty.add(id)
      }
    }
    return id
  }
  sample(id, x, y, z, radius) {
    this.margin = Math.max(this.margin, radius)
    const index = key(Math.floor(x), Math.floor(z))
    if (!this.cells.has(index)) this.cells.set(index, [])
    this.cells.get(index).push({ hinge: this.hinges[id], x, y, z, radius })
  }
  // Predict a chest or face obstruction in the direction of travel. Use
  // rest samples so a leaf bending under the palm won't drop the guard.
  // Pack the strongest crossing on each side as (side, height, ahead, score).
  // With one output the legacy left-only query still returns its score.
  obstruction(p, floor, speed, out, right) {
    const c = Math.cos(p.heading),
      s = Math.sin(p.heading)
    const distance = 0.66 + 0.41 * speed
    const x1 = p.x - distance * s,
      z1 = p.z - distance * c
    const pad = 0.38 + this.margin
    let best = 0, other = 0, leftBlade, rightBlade
    for (let z = Math.floor(Math.min(p.z, z1) - pad); z <= Math.max(p.z, z1) + pad; z++)
      for (let x = Math.floor(Math.min(p.x, x1) - pad); x <= Math.max(p.x, x1) + pad; x++) {
        const cell = this.cells.get(key(x, z))
        if (!cell) continue
        for (const leaf of cell) {
          const y = leaf.y - floor,
            r = leaf.radius
          if (y <= 0.95 || y >= 1.79) continue
          const dx = leaf.x - p.x,
            dz = leaf.z - p.z
          const ahead = -s * dx - c * dz
          if (ahead <= 0.07 || ahead > distance + r) continue
          const side = dx * c - dz * s
          if (leaf.hinge.compliance <= 0) continue
          // A crossing blade belongs to one hand. Near the midline, sweep
          // it toward its root instead of fighting it with opposing palms.
          const root = leaf.hinge.pivot
          const lateral = Math.abs(side) < 0.06 ? (root.x - p.x) * c - (root.z - p.z) * s : side
          const useRight = right && lateral > 0
          const across = smooth(0.27 + r, 0.14 + r, Math.abs(side + (useRight ? -0.11 : 0.11)))
          const height = smooth(0.95, 1.21, y) * smooth(1.79, 1.57, y)
          const score = across * height * smooth(0.07, 0.33, ahead) * smooth(distance + r, 0.58, ahead)
          if (useRight) {
            if (score > other) {
              other = score
              rightBlade = leaf.hinge
              right.set(side, y, ahead, score)
            }
          } else if (score > best) {
            best = score
            leftBlade = leaf.hinge
            out.set(side, y, ahead, score)
          }
        }
      }
    if (right) {
      // Long blades can have samples on both sides of the chest.
      if (leftBlade && leftBlade === rightBlade) {
        if (best >= other) other = 0
        else best = 0
      }
      out.w = best
      right.w = other
    }
    return best
  }
  reset() {
    for (const b of this.active) {
      b.speed.set(0, 0, 0)
      b.angle.set(0, 0, 0)
      b.rotation.identity().toArray(this.data, b.id * 4)
      this.dirty.add(b.id)
      b.weight = 0
    }
    this.upload()
    this.active.clear()
    this.time = -1
  }
  // A capsule follows each bone between frames. Fixed maximum substeps
  // catch swinging hands and feet even when the display runs at 30 Hz.
  step(body, time) {
    if (time === this.time) return
    if (time < this.time || time - this.time > 0.28) this.reset()
    const first = this.time < 0
    const dt = first ? 1 / 60 : time - this.time
    this.time = time
    const steps = Math.ceil(dt * 90),
      h = dt / steps

    for (let s = 1; s <= steps; s++) {
      for (let i = 0; i < body.length; i++) {
        const { a, b, radius } = body[i]
        const prev = (this.rig[i] ??= { a: a.clone(), b: b.clone() })
        if (first || prev.a.distanceToSquared(a) > 2.25) {
          prev.a.copy(a)
          prev.b.copy(b)
        }
        const inv = 1 / (steps + 1 - s)
        const vx = (b.x - prev.b.x) * inv
        const vz = (b.z - prev.b.z) * inv
        prev.a.lerp(a, inv)
        prev.b.lerp(b, inv)
        this.touch(prev.a, prev.b, radius, vx, vz)
      }
      for (const b of this.active) {
        this.dirty.add(b.id)
        const { angle, speed, target, rotation, weight } = b
        const spring = weight ? 680 : 103
        speed.addScaledVector(target, spring * h).addScaledVector(angle, -spring * h)
        speed.multiplyScalar(1 / (1 + h * (weight ? 36 : 12)))
        angle.addScaledVector(speed, h)
        b.weight = 0
        target.set(0, 0, 0)
        const r = angle.length()
        if (!weight && r < 0.001 && speed.lengthSq() < 0.00025) {
          this.active.delete(b)
          speed.set(0, 0, 0)
          angle.set(0, 0, 0)
          rotation.identity()
        } else {
          const scale = r ? Math.sin(0.5 * r) / r : 0
          rotation.set(angle.x * scale, angle.y * scale, angle.z * scale, Math.cos(0.5 * r))
        }
        rotation.toArray(this.data, b.id * 4)
      }
    }
    this.upload()
  }
  upload() {
    if (!this.dirty.size && !this.pivotDirty.size) return
    // The first upload initializes every rest quaternion. After that
    // Three merges adjacent RGBA texels into a single sub-image upload.
    if (this.ready) {
      this.rotations.clearUpdateRanges()
      for (const id of this.dirty) this.rotations.addUpdateRange(id * 4, 4)
      for (const id of this.pivotDirty) this.rotations.addUpdateRange((side * side + id) * 4, 4)
    }
    this.rotations.needsUpdate = true
  }
  touch(a, b, radius, vx, vz) {
    const dx = b.x - a.x,
      dy = b.y - a.y,
      dz = b.z - a.z
    const inv = 1 / Math.max(0.00001, dx * dx + dy * dy + dz * dz)
    const margin = radius + this.margin
    for (let z = Math.floor(Math.min(a.z, b.z) - margin); z <= Math.max(a.z, b.z) + margin; z++)
      for (let x = Math.floor(Math.min(a.x, b.x) - margin); x <= Math.max(a.x, b.x) + margin; x++) {
        const cell = this.cells.get(key(x, z))
        if (!cell) continue
        for (const p of cell) {
          const reach = radius + p.radius
          let y = p.y - a.y
          if (y < Math.min(0, dy) - reach || y > Math.max(0, dy) + reach) continue
          let u = p.x - a.x,
            v = p.z - a.z
          const f = clamp((u * dx + y * dy + v * dz) * inv)
          u -= dx * f
          v -= dz * f
          y -= dy * f
          const d2 = u * u + v * v + y * y
          if (d2 >= reach * reach) continue
          const leaf = p.hinge
          const pressure = 1 - Math.sqrt(d2) / reach
          if (pressure <= leaf.weight) continue
          const r = leaf.pivot
          const rx = p.x - r.x,
            ry = p.y - r.y,
            rz = p.z - r.z
          // Use the moment about the root. Friction carries the petiole
          // along with a moving limb, then the spring releases it.
          u += 2.1 * vx
          v += 2.1 * vz
          y -= 0.035
          const axis = leaf.target.set(ry * v - rz * y, rz * u - rx * v, rx * y - ry * u)
          const lever = Math.max(0.22, Math.hypot(rx, ry, rz))
          axis.multiplyScalar(
            Math.min(1.08, (leaf.compliance * pressure * (reach + 0.09)) / lever) /
              Math.max(0.003, axis.length()),
          )
          leaf.weight = pressure
          this.active.add(leaf)
        }
      }
  }
  dispose() {
    this.texture.dispose()
    this.rotations.dispose()
  }
}
