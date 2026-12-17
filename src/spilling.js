import * as T from 'three'
import { seaDefines, seaMapsGLSL } from './material-arrays.js'
import { first } from './atmosphere.js'
import { smooth } from './coast.js'
import { changedItems } from './dynamic-attributes.js'
import { nearbySources, pageIndex } from './shore-pages.js'
import { seaLevel } from './surf.js'
import { fanStrips } from './rock-sheets.js'

// Follow the surface from the back of the crest to the forward tip,
// then underneath the falling tongue and back into the steep face.
// The two roots go below the single-valued buoyancy surface.
const reach = [-1.6, -0.5, 0.05, 0.34, 0.56, 0.72, 0.85, 0.93, 0.98, 1, 0.87, 0.71, 0.48, 0.25, 0.18]
const rise = [-0.66, 0.05, 0.46, 0.81, 0.98, 1, 0.91, 0.76, 0.55, 0.31, 0.45, 0.56, 0.48, 0.05, -1]
const fall = [0, 0, 0, 0.03, 0.1, 0.23, 0.42, 0.66, 0.88, 1, 0.75, 0.4, 0.13, 0.02, 0]
const rows = reach.length
const tip = 9
const limit = 160

function patches(shore) {
  const nodes = new Map()
  const tiles = []
  for (const c of shore.cells) {
    const outer = c.i >= shore.pageSize
    const step = outer ? 1 : 2
    if (!c.wave || c.y > 0.2 || c.i % step || Math.floor(c.i / shore.w) % step) continue
    if (c.blend && c.basin && c.basin === shore.spring) continue
    nodes.set(c.i, { c, step, frame: -1, height: 0, rate: 0, energy: 0, stage: 0 })
  }
  for (const [i, a] of nodes) {
    const {
      step,
      c: { x, z },
    } = a
    const b = nodes.get(i + step),
      d = nodes.get(i + step * shore.w)
    const c = nodes.get(i + step * (shore.w + 1))
    if (!b || !c || !d || b.c.x < x || d.c.z < z) continue
    if (pageIndex((x + b.c.x) / 2, (z + d.c.z) / 2) !== +(i >= shore.pageSize)) continue
    tiles.push({ x, z, a, b, c, d })
  }
  return nearbySources(tiles, 8)
}

export function spillingCrests(scene, params, shore, sheets) {
  const near = patches(shore)
  const geometry = new T.BufferGeometry()
  const capacity = limit + fanStrips
  const pos = new T.BufferAttribute(new Float32Array(capacity * rows * 6), 3)
  const film = new T.BufferAttribute(new Float32Array(capacity * rows * 6), 3)
  geometry.setAttribute('position', pos.setUsage(T.DynamicDrawUsage))
  geometry.setAttribute('film', film.setUsage(T.DynamicDrawUsage))
  const indices = []
  for (let j = 0; j < capacity; j++)
    for (let k = 0; k < rows - 1; k++) {
      const i = j * 2 * rows + k
      indices.push(i, i + rows, i + 1, i + 1, i + rows, i + rows + 1)
    }
  geometry.setIndex(indices)
  const material = new T.ShaderMaterial({
    defines: seaDefines(params),
    uniforms: params,
    transparent: true,
    side: T.DoubleSide,
    depthWrite: true,
    vertexShader: `
      attribute vec3 film;
      varying vec3 point, sheet;
      void main(){
        point=position;
        sheet=film;
        gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);
      }`,
    fragmentShader:
      first +
      seaMapsGLSL +
      `
      uniform sampler2D depth;
      uniform vec2 size;
      varying vec3 point, sheet;
      void main(){
        if(gl_FragCoord.z>texture2D(depth,gl_FragCoord.xy/size).r)discard;
        if(sheet.z<0.){
          // A solid crest has a sun-facing shoulder and a sheltered
          // underside. Let the rolling rim entrain air as it falls.
          float s=sheet.x, fold=-sheet.z-1.;
          float weight=sheet.y*smoothstep(.10,.39,s)*(1.-smoothstep(.75,.98,s));
          if(weight<.025)discard;
          // Include height in the coordinates so pores retain their
          // size as the sheet turns vertical and accelerates downwards.
          vec2 uv=point.xz+vec2(.24,-.95)*point.y+vec2(.055*t,.11*s-.47*t);
          vec2 chop=chopAt(uv*.87).rg-.5;
          vec3 cells=foamAt(uv*2.34+.07*chop).rgb;
          vec3 ripple=foamAt(uv.yx*5.7+vec2(.13*t,.25*s-.29*t)).rgb;
          vec3 eye=normalize(cameraPosition-point);
          vec3 normal=normalize(cross(dFdx(point),dFdy(point)));
          if(dot(normal,eye)<0.)normal=-normal;
          normal=normalize(normal+.4*(ripple-.5)+.35*chop.xyx);
          float lit=visibility(point,vec3(0.,1.,0.));
          float gloss=pow(max(0.,dot(reflect(-eye,normal),sun)),105.);
          float through=pow(max(0.,dot(-eye,sun)),2.);
          float under=smoothstep(.61,.75,s);
          float edge=s+.12*(cells.g-.5)+.08*chop.y;
          float roll=smoothstep(.35,.55,edge)*(1.-smoothstep(.62,.76,edge));
          float bubbles=smoothstep(.21,.62,.36*cells.g+.29*ripple.r+.35*ripple.b);
          float foam=roll*(.25+.78*fold)*(.37+.63*bubbles);
          // Air cuts holes through the thin edge during free fall. Hide
          // the trailing return as the film tears open at impact.
          float tumble=smoothstep(.26,.88,fold)*smoothstep(.4,.65,s);
          float pores=smoothstep(.29,.58,.42*cells.r+.27*ripple.g+.31*cells.b);
          weight*=mix(1.,pores,tumble);
          if(weight<.04)discard;
          float glancing=pow(1.-sat(dot(eye,normal)),4.);
          vec3 body=mix(vec3(.024,.17,.18),vec3(.16,.5,.45),.13+.34*roll+.47*cells.r);
          body*=ambient+direct*lit*(.14+.53*through+.32*max(0.,dot(normal,sun)));
          body=mix(body,ambient*vec3(.66,.87,1.),.44*glancing);
          body*=1.-.57*under;
          vec3 white=(ambient+direct*lit*(.56+.33*max(0.,normal.y)))*(.64+.79*ripple.g);
          vec3 color=mix(body,white,foam)+direct*lit*gloss*(1.-foam);
          gl_FragColor=vec4(storeLight(color),weight*(.66+.32*foam));
          return;
        }
        vec2 uv=point.xz*1.8+vec2(.035*t,sheet.x*.29-.31*t);
        // The third coordinate above one spans the width of a rock
        // splash. Carry the holes in the foam with the stretching film.
        bool impact=sheet.z>1.5;
        if(impact)uv=.87*point.xz+vec2(.18*sheet.z,.23*sheet.x+.43*point.y);
        vec3 pores=foamAt(uv).rgb;
        vec3 n=normalize(cross(dFdx(point),dFdy(point)));
        n=normalize(n+.27*(pores-.5));
        float rim=smoothstep(.33,.9,sheet.x);
        float airFill=smoothstep(.33,.91,pores.g+.28*rim+.09*sheet.z);
        float alpha=sheet.y*smoothstep(.0,.26,sheet.x)*mix(1.,airFill,rim);
        if(impact){
          float beads=smoothstep(.18,.62,pores.g+.21*pores.b);
          airFill=.49+.34*beads+.16*rim;
          alpha=sheet.y*smoothstep(.0,.21,sheet.x)*(.16*(1.-rim)+1.23*beads);
        }else{
          // The connected particle skin thins into individual drops.
          float edge=sheet.x+.14*(pores.r-.5);
          float curl=smoothstep(.54,.74,edge)*(1.-smoothstep(.86,1.,edge));
          float beads=smoothstep(.21,.64,.46*pores.g+.36*pores.b+.18*pores.r);
          float fall=smoothstep(.22,.81,sheet.z);
          float seam=curl*(.26+.74*beads)*(.16+.84*fall);
          airFill=mix(airFill*(.28+.72*fall),1.,seam);
          alpha=max(alpha,sheet.y*seam);
        }
        if(alpha<.015)discard;
        vec3 eye=normalize(cameraPosition-point);
        float lit=visibility(point,vec3(0.,1.,0.));
        float through=pow(max(0.,dot(-eye,sun)),3.);
        float flash=pow(max(0.,dot(reflect(-eye,n),sun)),88.);
        vec3 body=vec3(.19,.64,.61)*(ambient+direct*lit*(.37+.8*through));
        vec3 airLight=(ambient+direct*lit*(.44+.4*abs(n.y)))*(.69+.48*pores.g);
        vec3 color=mix(body,airLight,airFill)+direct*lit*flash*(1.28-.8*airFill);
        gl_FragColor=vec4(storeLight(color),alpha*(.28+.39*airFill));
      }`,
  })
  material.forceSinglePass = true
  const mesh = new T.Mesh(geometry, material)
  mesh.frustumCulled = mesh.visible = false
  mesh.renderOrder = 1
  scene.add(mesh)
  let count = 0,
    frame = 0
  const sample = {}
  const ends = [{}, {}]
  const recent = []
  function read(node, t) {
    if (node.frame === frame) return
    node.frame = frame
    const { wave, blend = 0, i } = node.c
    const h = blend === 1 ? 0 : seaLevel(wave, t, sample)
    node.height = h + blend * (shore.previousHeight[i] - h)
    const measured = (shore.contact.signal[4 * i + 3] - 128) / 252
    node.rate = (blend === 1 ? measured : sample.rate + blend * (measured - sample.rate)) - 0.145
    node.energy =
      (blend === 1 ? 0 : (1 - blend) * smooth(0.012, 0.094, sample.swell)) +
      (blend * shore.current[4 * i + 2]) / 255
    // In a solved basin the rise already marks a compressing bore.
    // Elsewhere follow the same shoaling phase as the travelling crest.
    // A high set curls over the deeper shelf. Use the actual incoming
    // height so the break can travel along the crest and fade at either end.
    const large = blend === 1 ? 0 : smooth(0.27, 0.44, Math.max(sample.swell, sample.setHeight))
    node.large = large * (1 - blend)
    const stage = blend === 1 ? 0 : sample.breakAge * (1 - large) + 3.1 * (wave[11] - 0.69) * large
    node.stage = stage * (1 - blend) + 0.27 * blend
  }
  function edge(a, b, out, t, fade) {
    const f = a.rate / (a.rate - b.rate)
    const g = 1 - f
    const x = g * a.c.x + f * b.c.x,
      z = g * a.c.z + f * b.c.z
    const y = g * a.height + f * b.height
    const depth = y - g * a.c.y - f * b.c.y
    const phase = Math.sin(2.4 * x + 0.86 * z - 1.15 * t) + 0.31 * Math.sin(6.2 * x - 2.4 * z + 2.6 * t)
    // Offset neighbouring sections slightly so the spill peels along
    // the crest. It can only overturn while crossing the break zone.
    const stage = g * a.stage + f * b.stage + 0.08 * phase
    const large = g * a.large + f * b.large
    const arc = smooth(-0.36, -0.04, stage) * (1 - smooth(0.42, 0.79, stage))
    const strength =
      (g * a.energy + f * b.energy) *
      smooth(0.026, 0.116, depth) *
      (1 - smooth(0.31 + 0.58 * large, 0.49 + 0.72 * large, depth))
    out.x = x
    out.y = y
    out.z = z
    out.dx = g * a.c.fx + f * b.c.fx
    out.dz = g * a.c.fz + f * b.c.fz
    out.fold = smooth(-0.05, 0.58, stage)
    const gap = smooth(-1.22, 0.57, phase)
    out.alpha = fade * arc * (0.81 + 0.19 * gap) * smooth(0.07, 0.53, strength)
    const lift = (0.084 + 0.124 * large) * strength * arc * (0.82 + 0.18 * gap)
    out.height = Math.max(0, Math.min(depth * 0.46, lift))
    out.run = out.height * (1.22 + 1.6 * out.fold)
    const px = x + out.dx * out.run * reach[tip],
      pz = z + out.dz * out.run * reach[tip]
    // A steep front can be several lip heights below the crest. Drop
    // the tip to the local waterline instead of a fixed vertical offset.
    const below = out.height > 0.004 && out.fold > 0 ? shore.level(px, pz, t) : y
    out.drop = out.fold * out.fold * (0.63 * out.height + Math.max(0, y - below))
    out.px = px
    out.pz = pz
  }
  function write(e, start) {
    for (let k = 0; k < rows; k++) {
      const s = k / (rows - 1)
      const run = reach[k] * (reach[k] < 0 ? e.height : e.run)
      const lift = e.height * rise[k] - e.drop * fall[k]
      pos.setXYZ(start + k, e.x + e.dx * run, e.y + lift, e.z + e.dz * run)
      film.setXYZ(start + k, s, e.alpha, -1 - e.fold)
    }
  }
  function step(t, p, collapse, release) {
    count = 0
    frame++
    if (recent.length && recent.at(-1).t > t) recent.length = 0
    while (recent.length && t - recent[0].t > 0.38) recent.shift()
    const field = shore.current
    for (const { x, z, a, b, c, d } of near(p)) {
      const r2 = (x - p.x) ** 2 + (z - p.z) ** 2
      if (
        r2 > 49 ||
        Math.max(
          field[4 * a.c.i + 2],
          field[4 * b.c.i + 2],
          field[4 * c.c.i + 2],
          field[4 * d.c.i + 2],
        ) < 22
      )
        continue
      read(a, t)
      read(b, t)
      read(c, t)
      read(d, t)
      // Keep the landward zero crossing of the rise threshold. Reject
      // falling faces and the two ambiguous saddle configurations.
      const ab = a.rate > 0 !== b.rate > 0,
        bc = b.rate > 0 !== c.rate > 0
      const cd = c.rate > 0 !== d.rate > 0,
        da = d.rate > 0 !== a.rate > 0
      if (ab + bc + cd + da !== 2) continue
      const slope =
        (b.rate + c.rate - a.rate - d.rate) * a.c.fx + (c.rate + d.rate - a.rate - b.rate) * a.c.fz
      if (slope < 0.04) continue
      const fade = (1 - smooth(24, 49, r2)) * smooth(0.04, 0.22, slope)
      let k = 0
      if (ab) edge(a, b, ends[k++], t, fade)
      if (bc) edge(b, c, ends[k++], t, fade)
      if (cd) edge(c, d, ends[k++], t, fade)
      if (da) edge(d, a, ends[k], t, fade)
      const [e, f] = ends
      if (Math.max(e.alpha, f.alpha) < 0.04) continue
      const stone = shore.rocks.at((e.x + f.x) / 2, (e.z + f.z) / 2)
      if (stone && stone[1] > e.y && stone[0] < e.y) continue
      write(e, count * 2 * rows)
      write(f, (count * 2 + 1) * rows)
      count++
      if (e.fold > 0.64 && e.alpha > 0.43 && e.height > 0.026) {
        const { px, pz } = e
        // Several small folds can feed the same subsurface plume.
        // Keep particle coverage independent of the foam and wake budget.
        release?.(px, pz, e.height, e.dx, e.dz, e.fold, e.y)
        if (
          collapse &&
          recent.length < 8 &&
          !recent.some((hit) => (hit.x - px) ** 2 + (hit.z - pz) ** 2 < 0.38)
        ) {
          recent.push({ x: px, z: pz, t })
          collapse(px, pz, t, Math.min(1, e.height * 6), e.dx, e.dz)
        }
      }
      if (count === limit) break
    }
    if (sheets) count = sheets.write(pos, film, count, rows)
    mesh.visible = count > 0
    geometry.setDrawRange(0, count * (rows - 1) * 6)
    changedItems(pos, count * 2 * rows)
    changedItems(film, count * 2 * rows)
  }
  return {
    material,
    step,
    reset() {
      recent.length = count = 0
      mesh.visible = false
    },
    get count() {
      return count
    },
  }
}
