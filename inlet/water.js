import * as T from 'three/webgpu'
import {
  Fn,
  vec2,
  vec3,
  vec4,
  float,
  uniform,
  uv,
  dot,
  normalize,
  sin,
  cos,
  fract,
  floor,
  mix,
  exp,
  smoothstep,
  texture,
  textureStore,
  globalId,
  screenUV,
  viewportTexture,
  viewportDepthTexture,
  cameraFar,
  cameraPosition,
  linearDepth,
  positionWorld,
  positionLocal,
  reflector,
  cameraViewMatrix,
  reflect,
  length,
} from 'three/tsl'
import { w, h, west, south, cell } from './model.js'
import { patch } from './landscape.js'
import { rng, clamp as sat, smooth } from '../src/coast.js'

// Two RGBA8 maps feed water, bed and wet rocks on both renderers.
// Surface, depth, suspended sand and foam, then planar velocity and film.
export function waterState() {
  const data = new Uint8Array(w * h * 4)
  const map = new T.DataTexture(data, w, h)
  map.magFilter = map.minFilter = T.LinearFilter
  const motion = new T.DataTexture(new Uint8Array(w * h * 4), w, h)
  motion.magFilter = motion.minFilter = T.LinearFilter
  const t = uniform(0),
    rain = uniform(0),
    surge = uniform(0)
  const current = (point) => {
    const coords = point.sub(vec2(west, south)).div(vec2(cell * w, cell * h))
    return texture(motion, coords)
      .level(0)
      .sub(vec4(0.5, 0.5, 0.32, 0))
  }
  const field = (point) => {
    const coords = point.sub(vec2(west, south)).div(vec2(cell * w, cell * h))
    return texture(map, coords)
      .level(0)
      .sub(vec4(0.32, 0, 0, 0))
  }
  function update(s) {
    t.value = s.time
    rain.value = s.rain
    surge.value = 0.145 * smooth(1.5, 6, s.age) * (1 - smooth(9, 17, s.age))
    const f = s.flow
    for (let i = 0; i < f.n; i++) {
      const d = f.depth[i]
      data[4 * i] = Math.round(
        255 * sat(0.32 + (d > 0.001 ? d + f.bed[i] : Math.min(0.002, f.bed[i] - 0.02))),
      )
      data[4 * i + 1] = Math.round(255 * sat(d))
      data[4 * i + 2] = Math.round(255 * sat(f.c[i] * 2))
      data[4 * i + 3] = Math.round(255 * sat(s.foam[i]))
      const out = motion.image.data
      out[4 * i] = Math.round(255 * sat(0.5 + f.u[i] * 0.2))
      out[4 * i + 1] = Math.round(255 * sat(0.5 + f.v[i] * 0.2))
      out[4 * i + 2] = Math.round(255 * sat(0.32 + s.film[i]))
    }
    map.needsUpdate = true
    motion.needsUpdate = true
  }
  return { t, rain, surge, field, current, update }
}

// Tileable wind chop. Integer frequencies close at the tile edges. Gravity
// dispersion sets the phase speed. Store analytical slopes to avoid aliasing
// derivatives of a height texture. Broad swell and playable depth stay separate.
function waveTile(renderer, { t, rain }) {
  const size = 256
  const evaluate = Fn(([p]) => {
    const random = rng(2110)
    const slope = vec2(0).toVar(),
      height = float(0).toVar()
    for (let i = 0; i < 16; i++) {
      const a = (random() - 0.5) * 1.95
      const f = 3 + i * i * 0.175
      const d = vec2(Math.round(Math.sin(a) * f), Math.round(Math.cos(a) * f))
      const k = (2 * Math.PI * f) / 6.4
      const phase = dot(d, p)
        .mul(Math.PI * 2)
        .add(random() * 6.28)
        .sub(t.mul(Math.sqrt(9.81 * k)))
      const amp = 0.032 / (1 + 0.075 * i)
      slope.addAssign(d.mul(cos(phase)).mul(amp / f))
      height.addAssign(sin(phase).mul(amp / k))
    }
    // Expanding rings decay independently at spatially staggered rain hits.
    const grid = p.mul(17)
    const seed = fract(sin(dot(floor(grid), vec2(32.7, 19.17))).mul(437.21))
    const age = fract(t.mul(1.63).add(seed))
    const delta = fract(grid).sub(0.5)
    const r = length(delta)
    const front = r.sub(age.mul(0.53))
    const ring = front
      .mul(73)
      .sin()
      .mul(exp(front.pow2().mul(-204)))
    slope.addAssign(delta.mul(ring).mul(age.oneMinus()).mul(rain).mul(1.38))
    return vec4(slope.mul(1.55).add(0.5), height.mul(15).add(0.5), 1)
  })
  if (renderer.backend.isWebGPUBackend) {
    const map = new T.StorageTexture(size, size)
    map.wrapS = map.wrapT = T.RepeatWrapping
    const pass = Fn(() => {
      const p = vec2(globalId.xy).add(0.5).div(size)
      textureStore(map, globalId.xy, evaluate(p)).toWriteOnly()
    })().compute([size / 8, size / 8, 1], [8, 8, 1])
    return { map, draw: () => renderer.compute(pass) }
  }
  const target = new T.RenderTarget(size, size, { depthBuffer: false })
  target.texture.wrapS = target.texture.wrapT = T.RepeatWrapping
  const mat = new T.NodeMaterial()
  mat.fragmentNode = evaluate(uv())
  const quad = new T.QuadMesh(mat)
  return {
    map: target.texture,
    draw() {
      renderer.setRenderTarget(target)
      quad.render(renderer)
      renderer.setRenderTarget(null)
    },
  }
}

export function water(scene, renderer, { maps }, state) {
  const { field, rain, t, surge } = state
  const wind = waveTile(renderer, state)
  const seaWeight = (p) => smoothstep(4.25, 6, p.y.negate()).max(smoothstep(4.35, 5.1, p.x.abs()))
  const swell = (p) =>
    sin(
      p.y
        .mul(1.43)
        .sub(t.mul(3.34))
        .add(sin(p.x.mul(0.75)).mul(0.45)),
    )
      .mul(0.064)
      .add(sin(p.y.mul(2.39).add(p.x.mul(0.72)).sub(t.mul(4.66))).mul(0.032))
      .add(sin(p.y.mul(0.74).sub(p.x.mul(0.22)).sub(t.mul(2.25))).mul(0.023))
      .mul(rain.mul(0.94).add(1))
      .add(surge)
  const waterline = (p) => mix(field(p).r, swell(p), seaWeight(p))
  const material = new T.MeshBasicNodeMaterial({
    transparent: true,
    side: T.DoubleSide,
    forceSinglePass: true,
  })
  const sheet = new T.Mesh(
    patch(() => 0, true),
    material,
  )
  sheet.renderOrder = 1
  sheet.frustumCulled = false
  const mirror = reflector({ resolutionScale: 0.45, bounces: false })
  mirror.target.rotation.x = -Math.PI / 2
  scene.add(mirror.target, sheet)

  material.positionNode = Fn(() => {
    const p = positionLocal.xz
    const chop = texture(wind.map, p.div(6.4)).level(0).b.sub(0.5).mul(0.04)
    return vec3(p.x, waterline(p).add(chop), p.y)
  })()

  material.colorNode = Fn(() => {
    const p = positionWorld.xz
    const wet = field(p).toVar()
    const sea = seaWeight(p).toVar()
    const v = normalize(cameraPosition.sub(positionWorld))
    const distance = length(cameraPosition.sub(positionWorld))
    const close = smoothstep(8, 32, distance).oneMinus()
    const dx = vec2(0.085, 0),
      dz = dx.yx
    const grade = vec2(
      waterline(p.add(dx)).sub(waterline(p.sub(dx))),
      waterline(p.add(dz)).sub(waterline(p.sub(dz))),
    )
      .div(0.17)
      .clamp(-0.62, 0.62)
    const ripple = texture(wind.map, p.div(6.4)).rg.sub(0.5)
    const fine = texture(maps.capillary, p.mul(0.89).sub(t.mul(vec2(0.024, 0.087)))).rg.sub(0.5)
    // The offshore wind is less sheltered. Keep the larger, crossing
    // wavelets past the distance where we filter out capillary detail.
    const crossing = texture(wind.map, p.yx.mul(vec2(0.068, -0.074))).rg.sub(0.5)
    const offshore = crossing
      .mul(0.54)
      .add(ripple.mul(0.27))
      .mul(sea)
      .mul(smoothstep(17, 57, distance).oneMinus())
    const gradient = grade
      .add(offshore)
      .add(ripple.mul(0.32).add(fine.mul(0.098)).mul(close).mul(rain.mul(1.6).add(1)))
    const n = normalize(vec3(gradient.x.negate(), 1, gradient.y.negate()))
    const distortion = cameraViewMatrix
      .mul(vec4(n.x, 0, n.z, 0))
      .xy.mul(vec2(1, -1))
      .clamp(-0.45, 0.45)
    const screen = viewportTexture()
    const depth = viewportDepthTexture()
    const path = linearDepth(depth).sub(linearDepth()).mul(cameraFar).max(0).toVar()
    const bend = screenUV.add(distortion.mul(0.074).mul(path.min(1))).clamp(0.001, 0.999)
    // Reject foreground rocks and dry parts of the branch in the bent sample.
    const valid = linearDepth(depth.sample(bend)).greaterThan(linearDepth())
    const bed = screen.sample(valid.select(bend, screenUV)).rgb
    const silt = wet.b.mul(sea.oneMinus())
    const absorb = mix(vec3(1.13, 0.38, 0.29), vec3(1.85, 2.13, 3.67), silt)
    const through = exp(absorb.mul(path.min(8)).negate())
    const clarity = mix(vec3(0.017, 0.3, 0.295), vec3(0.025, 0.194, 0.238), sea)
    const haze = mix(clarity, vec3(0.33, 0.228, 0.112), silt).mul(rain.mul(-0.43).add(1))
    const body = bed.mul(through).add(haze.mul(through.oneMinus()))
    mirror.uvNode = screenUV
      .flipX()
      .add(distortion.mul(vec2(-0.17, 0.12)))
      .clamp(0.002, 0.998)
    const cosine = dot(n, v).abs().clamp(0, 1)
    const fresnel = cosine.oneMinus().pow(5).mul(0.94).add(0.027).mul(sea.mul(-0.21).add(1))
    const highlight = dot(reflect(v.negate(), n), vec3(0.457, 0.83, -0.316))
      .max(0)
      .pow(290)
      .mul(3.7)
    const surface = mix(body, mirror.rgb, fresnel).add(highlight.mul(rain.oneMinus()))
    const flow = mix(state.current(p).rg.mul(5), vec2(0.07, 0.42), sea)
    const phase = fract(t.mul(0.81))
    const foamAt = (q) => texture(maps.foam, p.sub(flow.mul(q.sub(0.5))).mul(0.73)).rgb
    const froth = mix(foamAt(phase), foamAt(fract(phase.add(0.5))), phase.mul(2).sub(1).abs())
    const strip = smoothstep(0.025, 0.15, wet.g)
      .oneMinus()
      .mul(smoothstep(0, 0.025, wet.g))
    const foam = wet.a
      .add(strip.mul(0.18).mul(wet.a.add(0.32)))
      .mul(sea.oneMinus())
      .add(smoothstep(0.075, 0.11, swell(p).sub(surge)).mul(sea).mul(0.68))
    const lace = smoothstep(0.82, 1.36, foam.mul(0.82).add(froth.r))
      .mul(froth.b.mul(0.68).add(0.32))
      .mul(smoothstep(0.025, 0.39, foam))
    const air = mix(surface, vec3(0.88, 0.97, 0.98).mul(rain.mul(-0.37).add(1)), lace)
    // A swimmer sees the reflected riverbed outside Snell's window. A rough
    // surface scatters the transition around the water-to-air critical angle.
    const below = mirror.rgb.mul(vec3(0.58, 0.81, 0.83)).add(vec3(0.008, 0.064, 0.075))
    const window = mix(below, bed, smoothstep(0.6, 0.72, cosine))
    return v.y.greaterThan(0).select(air, window)
  })()
  return (s, under) => {
    mirror.target.rotation.x = under ? Math.PI / 2 : -Math.PI / 2
    mirror.target.position.y = s.level(0, 0)
    wind.draw()
  }
}
