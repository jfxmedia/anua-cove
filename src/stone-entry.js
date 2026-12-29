import * as T from 'three'
import { seaDefines, seaMapsGLSL } from './material-arrays.js'
import { first } from './atmosphere.js'
import { sheetReliefGLSL } from './foam-relief.js'
import { cornerGLSL, meshGLSL } from './water-layers.js'

// A thin, expanding crown tears into ballistic drops. As the cavity closes
// a much narrower jet follows. The two short sheets share one draw and
// the existing sun, sky and canopy shadows. Dimensions are in metres.
const { sin, cos, sqrt, max, min, PI, hypot } = Math
const segments = 56,
  rows = 7

export function entryProfile(vx, vy, vz, depth) {
  const speed = hypot(vx, vy, vz)
  const energy = min(1.34, max(0.32, speed / 6.5)) * min(1, sqrt(max(0, depth) / 0.17))
  const delay = 0.086 + 0.035 * energy
  return { vx, vz, depth, energy, delay, power: 0.38 + 0.92 * energy }
}

export function stoneEntry(waterScene, uniforms, swash) {
  const g = new T.BufferGeometry()
  const coords = new Float32Array(2 * (segments + 1) * (rows + 1) * 3)
  const film = new Float32Array(coords.length)
  const uv = new Float32Array((coords.length / 3) * 2)
  for (let i = 0; i < uv.length / 2; i++) {
    uv[2 * i] = (i % (segments + 1)) / segments
    uv[2 * i + 1] = (Math.floor(i / (segments + 1)) % (rows + 1)) / rows
  }
  const index = []
  for (let m = 0; m < 2; m++) {
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < segments; i++) {
        const k = (m * (rows + 1) + j) * (segments + 1) + i
        index.push(k, k + 1, k + segments + 1, k + 1, k + segments + 2, k + segments + 1)
      }
    }
  }
  g.setIndex(index)
  g.setAttribute('uv', new T.BufferAttribute(uv, 2))
  g.setAttribute('position', new T.BufferAttribute(coords, 3).setUsage(T.DynamicDrawUsage))
  g.setAttribute('film', new T.BufferAttribute(film, 3).setUsage(T.DynamicDrawUsage))
  const material = new T.ShaderMaterial({
    defines: seaDefines(uniforms),
    uniforms,
    transparent: true,
    side: T.DoubleSide,
    depthWrite: false,
    vertexShader: cornerGLSL + `
      attribute vec3 film;
      varying vec3 point, aeration;
      varying vec2 sheet;
      void main(){
        point=position;
        corner=cornerLabel(gl_VertexIndex,${segments + 1});
        aeration=film;
        sheet=uv;
        gl_Position=projectionMatrix*viewMatrix*vec4(point,1.);
      }`,
    fragmentShader:
      meshGLSL + first +
      seaMapsGLSL +
      sheetReliefGLSL +
      `
      uniform sampler2D depth;
      uniform vec2 size;
      varying vec3 point,aeration;
      varying vec2 sheet;
      void main(){
        float ink=meshLine();
        if(!showSurface){
          if(gl_FragCoord.z>textureLod(depth,gl_FragCoord.xy/size,0.).r)discard;
          gl_FragColor=wireOnly(ink);
          return;
        }
        // Stretch the same capillary pattern with the expanding sheet.
        // Thin patches break up before the denser rim sheds its droplets.
        vec2 uv=vec2(sheet.x,sheet.y*.19);
        vec3 pores=foamAt(uv).rgb;
        vec2 fold=chopAt(uv*2.).rg-.5;
        float holes=smoothstep(.19,.52,pores.g+.18*pores.b+.27*aeration.z);
        float torn=smoothstep(.22,.79,sheet.y);
        float alpha=aeration.x*mix(1.,holes,torn);
        vec2 dh=vec2(dFdx(holes),dFdy(holes));
        vec3 dx=dFdx(point),dy=dFdy(point);
        vec3 area=cross(dx,dy);
        vec3 n=normalize(area);
        n=normalize(n+.34*vec3(fold.x,pores.g-.5,fold.y));
        float froth=smoothstep(.24,.96,aeration.y+.32*aeration.z);
        bool visible=alpha>=.015 && gl_FragCoord.z<=textureLod(depth,gl_FragCoord.xy/size,0.).r;
        float lit=visible?visibility(point,vec3(0.,1.,0.)):0.;
        vec3 caps=sheetRelief(point,uv,froth*holes,visible,lit);
        if(!visible)discard;
        vec3 eye=normalize(cameraPosition-point);
        // Bend only the sun reflection toward the opening. The contour is
        // tangent to the folded sheet, even when the jet turns vertical.
        // Fade tears narrower than four pixels out by two pixels.
        vec3 slope=cross(dy*dh.x-dx*dh.y,n);
        float resolved=1.-smoothstep(.0625,.25,dot(dh,dh));
        float curl=.64*torn*holes*(1.-holes)*resolved*dot(n,eye);
        // Roll off at 300/m, limiting the normal tilt to atan(.16).
        slope*=inversesqrt(max(1.e-20,dot(slope,slope)+90000.*dot(area,area)));
        vec3 ray=reflect(-eye,normalize(n-curl*slope));
        float fres=pow(1.-clamp(abs(dot(n,eye)),.0,1.),4.);
        float glint=pow(clamp(dot(sun,ray),0.,1.),76.);
        froth*=caps.x;
        vec3 c=ambient*(.53+.47*froth)+direct*lit*(.22+.26*abs(n.y)+.28*froth);
        c=mix(c,horizon,.25*fres)+direct*lit*glint*2.1;
        c*=.70+.56*pores.g;
        c=mix(c,c*caps.y+direct*lit*caps.z,froth);
        gl_FragColor=vec4(meshTint(storeLight(c),ink),alpha*(.15+.38*froth+.32*fres));
      }`,
  })
  material.forceSinglePass = true
  const mesh = new T.Mesh(g, material)
  mesh.frustumCulled = mesh.visible = false
  mesh.renderOrder = 1
  waterScene.add(mesh)
  let event = null
  function start(x, z, t, profile) {
    event = { x, z, t, ...profile, recoil: false, phase: x * 39 + z * 63 + t * 7 }
  }
  function reset() {
    event = null
    mesh.visible = false
  }
  function step(time, wake) {
    if (!event) return
    const { x, z, t, energy: e, phase, delay, vx, vz } = event
    const age = time - t
    if (age > delay + 0.24 + 0.16 * e || age < 0) return reset()
    // Horizontal momentum remains briefly after entry. Integrate
    // exponential drag until the closing cavity takes over.
    if (age < delay) {
      const drag = Math.exp(-24 * age),
        travel = (1 - drag) / 24
      wake.moving(
        'stone',
        x + vx * travel,
        z + vz * travel,
        vx * drag,
        vz * drag,
        0.076,
        Math.min(event.depth, 0.085 * (1 - age / delay)),
        time,
      )
    }
    if (!event.recoil && age >= delay) {
      event.recoil = true
      wake.hit(x + vx * 0.021, z + vz * 0.021, -0.94 * e)
    }
    const level = swash.level(x, z, time)
    const duration = 0.19 + e * 0.102
    let k = 0
    for (let jet = 0; jet < 2; jet++) {
      const a = max(0, age - jet * delay)
      const u = min(1, a / (jet ? 0.24 + 0.16 * e : duration))
      const arc = 4 * u * (1 - u)
      const height = (jet ? 0.314 : 0.173) * e * arc
      const radius = jet ? 0.087 * e * (1 - 0.53 * u) : 0.043 + 0.263 * e * sqrt(u)
      for (let j = 0; j <= rows; j++) {
        const f = j / rows
        for (let i = 0; i <= segments; i++) {
          const theta = (2 * PI * i) / segments
          const dx = cos(theta),
            dz = sin(theta)
          const lobe =
            0.11 * sin(3 * theta - phase) +
            0.21 * sin(7 * theta + phase) +
            0.17 * sin(13 * theta - phase + 0.68 * sin(4 * theta)) +
            0.15 * cos(19 * theta + phase * 2)
          const tilt = (vx * dx + vz * dz) * 0.059
          const taper = jet ? 1 - 0.87 * sqrt(f) : 0.64 + 0.36 * f * f + 0.13 * tilt
          const r = radius * taper * (1 + 0.45 * f * lobe + 0.057 * sin(5 * theta + f * 9))
          const drift = jet ? 0.021 + a * f * 0.085 : a * (0.094 + 0.153 * f)
          coords[k] = x + r * dx + drift * vx
          coords[k + 1] = level - 0.015 + height * f * (1 + f * (jet ? 0.24 * lobe : lobe + tilt))
          coords[k + 2] = z + r * dz + drift * vz
          film[k] = arc * (jet ? 1 : min(1, max(0, 1.96 + 3.3 * lobe - 3.75 * f * u)))
          film[k + 1] = f
          film[k + 2] = lobe + tilt
          k += 3
        }
      }
    }
    g.attributes.position.needsUpdate = g.attributes.film.needsUpdate = true
    mesh.visible = true
  }
  return { start, reset, step, mesh }
}

// A forward-biased sheet and a narrow, delayed jet seed the same spray
// pool as rock impacts. Re-entry and deposition are handled once there.
export function throwSpray(drops, random, x, y, z, t, profile) {
  const { energy: e, vx, vz, delay } = profile
  for (let i = 0; i < (105 + 36 * e) * e; i++) {
    const jet = i % 4 === 0
    const theta = random() * 2 * PI,
      dx = cos(theta),
      dz = sin(theta)
    const speed = (jet ? 0.1 + 0.47 * random() : 0.56 + 1.32 * random()) * sqrt(e)
    const lift = jet ? 1.84 + random() * 1.54 : 0.85 + random() * 1.82
    const drift = jet ? 0.096 : 0.21 + random() * 0.16
    drops.push({
      x: x + (jet ? vx * 0.021 : dx * 0.064),
      z: z + (jet ? vz * 0.021 : dz * 0.064),
      y: y + 0.014,
      t: t + random() * 0.057 + (jet ? delay : 0),
      vx: dx * speed + vx * drift,
      vz: dz * speed + vz * drift,
      vy: lift * sqrt(e),
      r: (0.0021 + (jet ? 0.0087 : 0.0096) * random() ** 2) * sqrt(e),
    })
  }
}
