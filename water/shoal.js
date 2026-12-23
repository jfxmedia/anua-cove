import { skimSurface } from '../src/surface-contact.js'
import * as T from 'three'
import { changedItems } from '../src/dynamic-attributes.js'
import { first } from '../src/atmosphere.js'
import { receiveGLSL } from '../src/caustics.js'
import { clamp, land } from '../src/coast.js'
import { geometry } from '../src/geometry.js'

const { sin, cos, abs, hypot } = Math

// Two little shoals. A slender silver flank, dark lateral line and a
// forked, amber tail. Local +Z points from tail to nose.
function body() {
  const vertices = [],
    triangles = [],
    colors = []
  function point(x, y, z, tint) {
    vertices.push(x, y, z)
    colors.push(...tint)
    return vertices.length / 3 - 1
  }
  const silver = [0.46, 0.55, 0.48],
    green = [0.059, 0.116, 0.085],
    gold = [0.59, 0.254, 0.039],
    black = [0.012, 0.022, 0.017]
  for (let j = 0; j <= 18; j++) {
    const q = j / 18,
      r = 0.13 * (1 - q) + Math.sqrt(q * (1 - q)) * (1.01 + q * 1.76)
    for (let i = 0; i < 16; i++) {
      const a = (Math.PI * i) / 8,
        h = cos(a)
      const col =
        q < 0.75 && i % 8 === 4 ? black : h > 0.52 ? green : h > 0.25 ? [0.23, 0.33, 0.29] : silver
      const k = point(0.021 * r * sin(a), 0.034 * r * h, 0.224 * q - 0.096, col)
      const next = i === 15 ? k - 15 : k + 1
      if (j) triangles.push(k - 16, next - 16, k, k, next - 16, next)
    }
  }
  function fin(color, ...positions) {
    const indices = positions.map((p) => point(...p, color))
    for (let j = 2; j < indices.length; j++) triangles.push(indices[0], indices[j - 1], indices[j])
  }
  fin(
    gold,
    [0, 0.009, -0.086],
    [0, 0.037, -0.151],
    [0, 0, -0.127],
    [0, -0.037, -0.151],
    [0, -0.009, -0.086],
  )
  fin(green, [0, 0.028, 0.042], [0, 0.05, -0.005], [0, 0.019, -0.031])
  for (const side of [-1, 1]) {
    fin(gold, [side * 0.015, 0, 0.05], [side * 0.039, -0.022, 0.005], [side * 0.017, -0.013, 0.02])
    for (const [r, offset, tint] of [
      [0.008, 0.016, gold],
      [0.005, 0.018, black],
    ]) {
      for (let j = 0; j < 10; j++) {
        const a = j * 0.62831853
        fin(
          tint,
          [side * offset, 0.009, 0.092],
          ...[a, a + 0.62831853].map((v) => [side * offset, 0.009 + r * cos(v), 0.092 + r * sin(v)]),
        )
      }
    }
  }
  return geometry(vertices, triangles, null, colors)
}

export function shoals(world, u, swash) {
  const spring = swash.spring
  const fish = Array.from({ length: 18 }, (_, i) => ({
    i,
    sea: i >= 8,
    offset: i * 2.4,
    size: 0.56 + 0.33 * (0.5 + 0.5 * sin(27 * i)),
  }))
  const shape = body()
  const phase = new T.InstancedBufferAttribute(new Float32Array(fish.length), 1)
  shape.setAttribute('phase', phase)
  const surface = new T.ShaderMaterial({
    uniforms: u,
    side: T.DoubleSide,
    vertexShader: `
      attribute float phase;
      attribute vec3 shade;
      varying vec3 p,n,tint;
      void main(){
        vec3 v=position;
        float swing=1.-smoothstep(-.15,.075,v.z);
        v.x+=sin(phase+v.z*24.)*.043*swing*swing;
        p=(instanceMatrix*vec4(v,1.)).xyz;
        n=normalize(mat3(instanceMatrix)*normal);
        tint=shade;
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
      }`,
    fragmentShader:
      first +
      receiveGLSL +
      `
      varying vec3 p,n,tint;
      void main(){
        vec3 normal=normalize(n);
        vec3 view=normalize(cameraPosition-p);
        if(dot(normal,view)<0.)normal=-normal;
        float diffuse=max(.0,dot(normal,sun));
        float key=visibility(p,normal)*solarFocus(p,.37,diffuse);
        float glint=pow(max(0.,dot(normal,normalize(sun+view))),38.);
        vec3 col=tint*ambient*.49+direct*key*(tint*diffuse+.25*glint);
        gl_FragColor=vec4(storeLight(mist(col,p)),1.);
      }`,
  })
  const mesh = new T.InstancedMesh(shape, surface, fish.length)
  mesh.frustumCulled = false
  mesh.name = 'Spring and reef shoals'
  world.add(mesh)
  const obj = new T.Object3D()
  function reset() {
    for (const f of fish) {
      const { sea, i, offset } = f
      f.x = (sea ? -1.3 : 7.12) + cos(offset) * (0.41 + 0.053 * (i % 8))
      f.z = (sea ? -12.72 : 12.86) + sin(offset) * 0.48
      f.yaw = offset
      f.phase = offset
      f.flee = 0
      f.speed = 0.24
      f.lastSkim = undefined
    }
  }
  function disturb(x, z, power) {
    for (const f of fish) {
      if (hypot(f.x - x, f.z - z) > 1.2 + power * 1.6) continue
      f.away = Math.atan2(f.x - x, f.z - z)
      f.flee = clamp(power * 1.6, 0.26, 1)
    }
  }
  function advance() {
    const { time: t, dt, model } = spring
    for (const f of fish) {
      const { x, z, sea, offset } = f
      const x0 =
        (sea ? -1.3 : 7.13) + (sea ? 1.09 : 0.45) * sin(t * 0.64) + 0.48 * sin(t * 0.27 + offset)
      const z0 = (sea ? -12.7 : 13.19) + 0.37 * cos(t * 0.46) + 0.36 * cos(t * 0.33 + offset)
      let dx = x0 - x,
        dz = z0 - z
      for (const g of fish) {
        if (g === f || g.sea !== sea) continue
        const d2 = (g.x - x) ** 2 + (g.z - z) ** 2
        if (d2 < 0.08) {
          dx += ((x - g.x) * 0.096) / (d2 + 0.001)
          dz += ((z - g.z) * 0.096) / (d2 + 0.001)
        }
      }
      const target = f.flee > 0 ? f.away : Math.atan2(dx, dz)
      const turn = target - f.yaw
      const maxTurn = dt * (f.flee > 0 ? 9 : 3.4)
      f.yaw += clamp(Math.atan2(sin(turn), cos(turn)), -maxTurn, maxTurn)
      f.speed += dt * 8 * (0.13 + 0.19 * Math.min(1, hypot(dx, dz)) + f.flee - f.speed)
      f.flee = Math.max(0, f.flee - dt * 1.42)
      f.phase += dt * (7 + 17 * f.speed)
      const nx = x + dt * (sin(f.yaw) * f.speed + (sea ? 0 : 0.17 * spring.sample(model.u, x, z)))
      const nz = z + dt * (cos(f.yaw) * f.speed + (sea ? 0 : 0.17 * spring.sample(model.v, x, z)))
      const deep = sea || spring.sample(model.depth, nx, nz) > 0.21
      if (deep && (sea || nz > 11.85)) {
        f.x = nx
        f.z = nz
      } else {
        f.flee = 0
        f.yaw += 0.23
      }
    }
  }
  reset()
  return {
    reset,
    disturb,
    advance,
    draw(active, time, player, wake) {
      let n = 0
      if (active && player)
        for (const f of fish) {
          const { x, z, sea } = f
          if (abs(x - player.x) > 11 || abs(z - player.z) > 10) continue
          const top = swash.level(x, z, time)
          const floor = sea ? land(x, z) : spring.sample(spring.model.bed, x, z)
          if (top - floor < 0.14) continue
          obj.position.set(x, top - (top - floor) * (0.49 + 0.155 * sin(time * 0.98 + f.offset)), z)
          obj.rotation.set(0.06 * cos(f.offset + time), f.yaw, 0.09 * sin(f.phase), 'YXZ')
          obj.scale.setScalar(f.size * (sea ? 1.36 : 1))
          obj.updateMatrix()
          // Dorsal fin tip in the same pose as the visible fish.
          const m = obj.matrix.elements
          const tip = m[13] + 0.05 * m[5] - 0.005 * m[9]
          skimSurface(f, wake, time, top - tip, f.speed, 0.279 * obj.scale.x)
          phase.setX(n, f.phase)
          mesh.setMatrixAt(n++, obj.matrix)
        }
      mesh.visible = n > 0
      mesh.count = n
      changedItems(mesh.instanceMatrix, n)
      changedItems(phase, n)
    },
  }
}
