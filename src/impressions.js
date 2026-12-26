import * as T from 'three'
import { changedItems } from './dynamic-attributes.js'
import { land, clamp, smooth } from './coast.js'
import { tide } from './surf.js'
import { dryingRate } from './swash.js'
import { uniform } from './atmosphere.js'

// Keep the history in world coordinates. Only the area near the walker
// needs a high-resolution map. No CPU readback or per-pixel JS work.
const span = 10,
  maxPrints = 86,
  maxDrops = 340
export class SurfaceMemory {
  constructor(swash) {
    this.swash = swash
    this.surface = swash.level?.bind(swash) ?? tide
    this.reset()
  }
  reset() {
    this.prints = []
    this.patches = []
    this.feet = [0, 0]
    this.shins = 0
    this.last = -1
    this.deposits = 0
    this.eroded = 0
    this.dirty = true
  }
  stepAt(x, z, heading, side, t, load = 1) {
    const bed = land(x, z),
      depth = this.surface(x, z, t) - bed
    const i = side > 0 ? 1 : 0
    const pore = this.swash.sample(x, z)
    let water = this.feet[i]
    if (depth > -0.012) water = 1
    else water = Math.max(0.52 * water, 0.62 * pore * pore)
    const transfer = Math.max(this.feet[i], water)
    this.feet[i] = water
    if (depth > 0.05 || bed < -0.17) return
    // Dry loose sand slumps. Damp packed sand preserves the toes and rim.
    const sand = 1 - smooth(0.46, 0.92, bed)
    const shape =
      load *
      ((0.77 + 0.22 * pore) * sand + 0.18 * (1 - sand)) *
      (0.965 + 0.035 * Math.sin(x * 7 + z * 12))
    this.prints.push({ x, z, heading, side, bed, t, shape, water: transfer, film: transfer * 0.69 })
    if (this.prints.length > maxPrints) this.prints.shift()
    this.dirty = true
  }
  deposit(x, z, r, t) {
    if (land(x, z) < this.surface(x, z, t)) return
    this.deposits++
    this.patches.push({ x, z, t, r: clamp(r * 2.6, 0.011, 0.052), water: 0.72, film: 0.85 })
    if (this.patches.length > maxDrops) this.patches.shift()
  }
  step(p, t, hour) {
    if (t < this.last) this.reset()
    if (t === this.last) return
    const start = this.last < 0 ? t : this.last
    const dt = t - start
    this.last = t
    const dry = dryingRate(hour)
    const immersed = this.surface(p.x, p.z, t) - land(p.x, p.z) - p.lift
    this.shins = Math.max(0, immersed + 0.024, this.shins - dt * (0.012 + 0.02 * dry))
    for (let i = 0; i < 2; i++)
      this.feet[i] = immersed > 0.045 ? 1 : this.feet[i] * Math.exp(-dt * 0.071 * dry)
    for (let i = this.prints.length - 1; i >= 0; i--) {
      const m = this.prints[i]
      const d = t - Math.max(m.t, start)
      if (d <= 0) continue
      // Break up a print even if the event straddles a slow browser frame.
      let drowned = 0
      const samples = Math.min(18, Math.ceil(d / 0.1))
      for (let j = 0; j < samples; j++)
        drowned +=
          (smooth(-0.003, 0.038, this.surface(m.x, m.z, t - (d * j) / samples) - m.bed) * d) / samples
      m.shape *= Math.exp(-d / 48 - 5.3 * drowned)
      m.water *= Math.exp((-d * dry) / 12 - 6 * drowned)
      m.film *= Math.exp(-d * 1.17 - 6 * drowned)
      if (m.shape < 0.029 && m.water < 0.032) {
        if (drowned > 0) this.eroded++
        this.prints.splice(i, 1)
      }
    }
    for (let i = this.patches.length - 1; i >= 0; i--) {
      const m = this.patches[i],
        d = Math.max(0, t - Math.max(m.t, start))
      m.water *= Math.exp((-d * dry) / 6)
      m.film *= Math.exp(-d * 1.3)
      if (m.water < 0.042) this.patches.splice(i, 1)
    }
  }
}

// The sole is asymmetric. Separate compression at the heel and ball, a
// gap beneath the medial arch and decreasing pressure toward the fifth toe.
const imprint = `
varying vec2 local;
varying vec4 weights;
float pad(vec2 c,vec2 size){
 return (1.-length((local-c)/size))*min(size.x,size.y);
}
void main(){
 if(weights.w<.5){
   float r=length(local);
   float spot=1.-smoothstep(.25,1.,r);
   gl_FragColor=vec4(0.,0.,spot*weights.y,spot*spot*weights.z);
   return;
 }
 float heel=pad(vec2(.001,-.081),vec2(.036,.051));
 float arch=pad(vec2(.022,-.022),vec2(.020,.063));
 float ball=pad(vec2(.001,.046),vec2(.051,.047));
 float toes=pad(vec2(-.036,.113),vec2(.016,.022));
 toes=max(toes,pad(vec2(-.006,.117),vec2(.0115,.016)));
 toes=max(toes,pad(vec2(.016,.109),vec2(.010,.015)));
 toes=max(toes,pad(vec2(.035,.099),vec2(.009,.013)));
 toes=max(toes,pad(vec2(.052,.084),vec2(.008,.012)));
 float dist=max(max(heel,arch),max(ball,toes));
 float core=max(max(.98*smoothstep(-.008,.014,heel),.57*smoothstep(-.004,.013,arch)),
                max(smoothstep(-.008,.016,ball),.82*smoothstep(-.004,.009,toes)));
 float rim=(1.-smoothstep(.001,.015,abs(dist+.007)))*(1.-core);
 float damp=smoothstep(-.009,.009,dist);
 gl_FragColor=vec4(core*weights.x,rim*weights.x,damp*weights.y,weights.z*core);
}`

export function impressions(u, swash, compact) {
  const memory = new SurfaceMemory(swash)
  const n = compact ? 800 : 1280
  const target = new T.WebGLRenderTarget(n, n, { depthBuffer: false, stencilBuffer: false })
  const center = new T.Vector2()
  u.printMap = uniform(target.texture)
  u.printCenter = uniform(center)
  u.legLine = uniform(0)
  const scene = new T.Scene(),
    camera = new T.Camera()
  const geo = new T.InstancedBufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3))
  geo.setIndex([0, 1, 2, 2, 1, 3])
  for (const name of ['pose', 'mass'])
    geo.setAttribute(
      name,
      new T.InstancedBufferAttribute(new Float32Array(4 * (maxPrints + maxDrops)), 4).setUsage(
        T.DynamicDrawUsage,
      ),
    )
  const { pose, mass } = geo.attributes
  const mat = new T.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    transparent: true,
    blending: T.CustomBlending,
    blendSrc: T.OneFactor,
    blendDst: T.OneFactor,
    side: T.DoubleSide,
    forceSinglePass: true,
    vertexShader: `
      attribute vec4 pose,mass;
      varying vec2 local;
      varying vec4 weights;
      void main(){
        bool foot=mass.w>.5;
        vec2 q=position.xy*(foot?vec2(.084,.165):vec2(pose.w));
        local=foot?vec2(q.x*pose.w,-q.y):position.xy;
        weights=mass;
        float c=cos(pose.z),s=sin(pose.z);
        gl_Position=vec4((pose.xy+mat2(c,-s,s,c)*q)*.2,0.,1.);
      }`,
    fragmentShader: imprint,
  })
  const obj = new T.Mesh(geo, mat)
  obj.name = 'Wet soles and leaf drip deposits'
  obj.frustumCulled = false
  scene.add(obj)
  const clear = new T.Color()
  // The target persists across resets. Clear once on first use and whenever
  // the last visible mark disappears, including after moving the window.
  let updated = -1, empty = false
  function draw(renderer, p, t, hour) {
    memory.step(p, t, hour)
    u.legLine.value = land(p.x, p.z) + p.lift + memory.shins
    const x = 0.5 * Math.round(p.x * 2),
      z = 0.5 * Math.round(p.z * 2)
    if (!memory.dirty && t - updated < 0.079 && center.x === x && center.y === z) return
    center.set(x, z)
    updated = t
    memory.dirty = false
    let count = 0
    for (const list of [memory.prints, memory.patches]) {
      for (const m of list) {
        const dx = m.x - x,
          dz = m.z - z
        if (Math.max(Math.abs(dx), Math.abs(dz)) > span / 2 + 0.2) continue
        const age = Math.max(0, t - m.t)
        pose.setXYZW(
          count,
          dx,
          dz,
          m.side ? m.heading - 0.07 * m.side : 0,
          m.side || m.r * (0.81 + 0.59 * smooth(0, 2, age)),
        )
        mass.setXYZW(count, m.shape || 0, m.water, m.film, m.side ? 1 : 0)
        count++
      }
    }
    geo.instanceCount = count
    if (!count && empty) return
    changedItems(pose, count)
    changedItems(mass, count)
    renderer.getClearColor(clear)
    const alpha = renderer.getClearAlpha()
    renderer.setClearColor(0, 0)
    renderer.setRenderTarget(target)
    renderer.render(scene, camera)
    empty = count === 0
    renderer.setClearColor(clear, alpha)
  }
  return {
    scene,
    memory,
    draw,
    reset: () => memory.reset(),
    dispose() {
      target.dispose()
      geo.dispose()
      mat.dispose()
    },
  }
}
