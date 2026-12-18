import * as T from 'three'
import { seaDefines, seaMapsGLSL } from './material-arrays.js'
import { first } from './atmosphere.js'
import { smooth } from './coast.js'
import { changedItems } from './dynamic-attributes.js'
import { nearbySources, pageIndex } from './shore-pages.js'
import { seaLevel } from './surf.js'
import { beadGLSL } from './swash-front.js'
import { crossingStrips, fanStrips } from './rock-sheets.js'

// Follow the surface from the back of the crest to the forward tip,
// then underneath the falling tongue and back into the steep face.
// The two roots go below the single-valued buoyancy surface.
const reach = [-1.6, -0.5, 0.05, 0.34, 0.56, 0.72, 0.85, 0.93, 0.98, 1, 0.87, 0.71, 0.48, 0.25, 0.18]
const rise = [-0.66, 0.05, 0.46, 0.81, 0.98, 1, 0.91, 0.76, 0.55, 0.31, 0.45, 0.56, 0.48, 0.05, -1]
const fall = [0, 0, 0, 0.03, 0.1, 0.23, 0.42, 0.66, 0.88, 1, 0.75, 0.4, 0.13, 0.02, 0]
const rows = reach.length
const tip = 9
const limit = 160
const gravity = 9.81

export const lipFoamGLSL = `
// As the tip falls, the high point moves back from row five toward
// row three of the folded sheet. Fresh air collects there first.
float lipFoam(float s,float fold,float clump,float beads){
  float top=.35-.12*fold;
  float d=s-top+.105*(beads-.5);
  float spread=.09+.22*clump+.14*fold;
  float crown=smoothstep(-.08-.12*clump,-.02,d)*(1.-smoothstep(.035,spread,d));
  float air=smoothstep(.23,.69,.60*clump+.40*beads+.20*fold);
  return crown*air*(.45+.55*beads);
}
`

function patches(shore) {
  const nodes = new Map()
  const tiles = []
  for (const c of shore.cells) {
    const outer = c.i >= shore.pageSize
    const step = outer ? 1 : 2
    if (!c.wave || c.y > 0.2 || c.i % step || Math.floor(c.i / shore.w) % step) continue
    if (c.blend && c.basin && c.basin === shore.spring) continue
    nodes.set(c.i, {
      c,
      step,
      sand: 0,
      frame: -1,
      height: 0,
      rate: 0,
      energy: 0,
      stage: 0,
      speed: 0,
      air: 0,
      large: 0,
      dx: c.fx,
      dz: c.fz,
    })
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
  const capacity = limit + fanStrips + crossingStrips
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
      beadGLSL +
      lipFoamGLSL +
      `
      uniform sampler2D depth;
      uniform float foamAmount;
      uniform vec2 size;
      varying vec3 point, sheet;
      void main(){
        if(gl_FragCoord.z>texture2D(depth,gl_FragCoord.xy/size).r)discard;
        if(sheet.z<0.){
          // A solid crest has a sun-facing shoulder and a sheltered
          // underside. Let the rolling rim entrain air as it falls.
          float s=sheet.x, fold=-sheet.z-1.;
          float weight=sheet.y*smoothstep(.015,.21,s)*(1.-smoothstep(.75,.98,s));
          // Inside the curl one grid rib can span the whole view.
          // Ease away the folded overlay as the eye crosses it. The
          // continuous water surface and detached spray remain visible.
          vec3 ray=cameraPosition-point;
          weight*=smoothstep(.008,.21,dot(ray,ray));
          if(weight<.025)discard;
          // Follow the folded sheet from shoulder to tip. Its row
          // coordinate survives the turn through vertical and the drop.
          // The broad patches turn slowly. The thinner film accelerates
          // past them as the sheet falls, pulling its holes into strands.
          vec2 uv=vec2(point.x+.12*point.z,.62*s-.115*fold);
          vec2 chop=chopAt(uv*.87+vec2(.065,-.15)*t).rg-.5;
          vec3 pack=foamAt(uv*.81+.085*chop-vec2(.031,.12)*t).rgb;
          vec2 film=uv+vec2(.043,-.34)*t+.062*chop+.052*(pack.rb-.5);
          vec3 cells=foamAt(film*vec2(2.15,1.65)).rgb;
          vec3 ripple=foamAt(film.yx*4.57+vec2(-.29*t,.21*s-.14*t)).rgb;
          vec3 eye=normalize(ray);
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
          // Broad pockets travel with the shoulder. Fine cells fray
          // their boundaries before they tumble down the falling lip.
          float clump=smoothstep(.34,.66,.60*pack.r+.40*cells.r+.44*chop.x);
          float crown=lipFoam(s,fold,clump,bubbles);
          // Separate the clear lifting face from the falling white threads.
          // Columns share a source on the crest but end at different rows.
          float fingers=smoothstep(.28,.74,.52*pack.g+.35*cells.g+.22*clump);
          // Strain stretches the walls of the descending film. Preserve
          // a narrow curling rim at the ends of the longer fingers.
          float reach=.36+.21*fold+.22*fingers;
          float streak=smoothstep(.28,.43,s)*(1.-smoothstep(reach-.12,reach,edge));
          float rim=(1.-smoothstep(.012,.074,abs(edge-reach+.055)))*fingers*fold;
          float spilling=smoothstep(.07,.78,fold)*fingers*streak;
          float wash=roll*(.12+.88*fold)*(.24+.76*bubbles)*(.28+.72*clump);
          float web=smoothstep(.28,.76,.71*cells.g+.29*pack.g+.18*ripple.g);
          float veil=streak*fold*(.24+.76*fingers)*(.18+.82*web);
          // A clear shoulder thickens into broken white fingers. Keep
          // the sunlit rim narrow until there is air in the falling sheet.
          float foam=max(crown*(.54+.57*clump+.31*fold),max(wash,spilling*(.54+.46*bubbles))+.6*veil);
          foam=max(foam,rim*(.44+.56*bubbles));
          float holes=smoothstep(.49,.76,cells.r+.14*ripple.r)*(1.-web)*streak*fold;
          foam*=1.-.71*holes;
          float pixel=length(fwidth(uv));
          float fine=1.-smoothstep(.003,.013,pixel);
          if(fine>.004){
            vec2 bead=swashBead(.86*(film+.012*ripple.rg),1.43*t,.86*pixel);
            foam=foam*(1.-.35*fine*bead.y)+fine*bead.x*(.29*web+.57*crown);
          }
          foam=sat(foam*sat(foamAmount));
          // Air cuts holes through the thin edge during free fall. Hide
          // the trailing return as the film tears open at impact.
          float tumble=smoothstep(.26,.88,fold)*smoothstep(.4,.65,s);
          float pores=smoothstep(.29,.58,.42*cells.r+.27*ripple.g+.31*cells.b);
          weight*=mix(1.,max(rim,max(pores,max(veil,spilling)))*(1.-.8*holes),tumble);
          if(weight<.04)discard;
          float glancing=pow(1.-sat(dot(eye,normal)),4.);
          vec3 body=mix(vec3(.036,.19,.16),vec3(.21,.52,.44),.13+.34*roll+.47*cells.r);
          body*=ambient+direct*lit*(.14+.53*through+.32*max(0.,dot(normal,sun)));
          body=mix(body,ambient*vec3(.66,.87,1.),.44*glancing);
          body*=1.-.41*under;
          weight*=(.84+.16*max(foam,roll))*(1.-.54*glancing*(1.-web));
          vec3 white=(ambient+direct*lit*(.62+.33*max(0.,normal.y)))*(.82+.45*ripple.g+.19*crown);
          vec3 color=mix(body,white,foam)+direct*lit*gloss*(1.-foam);
          gl_FragColor=vec4(storeLight(color),weight*(.68+.31*foam));
          return;
        }
        vec2 uv=point.xz*1.8+vec2(.035*t,sheet.x*.29-.31*t);
        // The third coordinate above one spans the width of a rock
        // splash. Carry the holes in the foam with the stretching film.
        bool impact=sheet.z>1.5;
        if(impact)uv=.87*point.xz+vec2(.18*sheet.z,.23*sheet.x+.43*point.y-.28*t);
        bool meeting=sheet.z>9.;
        bool airborne=sheet.z>11.5;
        bool web=sheet.z>5.;
        // Material coordinates stretch between the rim particles. Use
        // the bubble channel to open holes behind the aerated edge.
        if(web)uv=vec2(1.45*sheet.z,.34*sheet.x)+.39*point.xz+vec2(.035,-.13)*t;
        if(meeting)uv=vec2(.5*(sheet.z-10.),.24*sheet.x)+.72*point.xz;
        // The pressure-driven skin has no prescribed rim. Shade by
        // clearance above the moving surface and entrained air instead.
        if(airborne)uv=1.7*point.xz+vec2(.49*point.y,.17*sheet.x);
        vec3 pores=foamAt(uv).rgb;
        vec3 n=normalize(cross(dFdx(point),dFdy(point)));
        n=normalize(n+.27*(pores-.5));
        float rim=smoothstep(.33,.9,sheet.x);
        float airFill=smoothstep(.33,.91,pores.g+.28*rim+.09*sheet.z);
        float alpha=sheet.y*smoothstep(.0,.26,sheet.x)*mix(1.,airFill,rim);
        if(airborne){
          float fill=sheet.z-12.;
          float lace=smoothstep(.17,.69,.73*pores.g+.42*pores.r+.17*fill);
          airFill=sat(.26+.42*lace+.23*rim+.18*fill);
          alpha=sheet.y*(.19+.84*lace+.22*rim);
        }else if(meeting){
          // APIC has already folded and torn this skin. Leave its clear
          // shoulders visible as the collision fills the rim with air.
          float film=smoothstep(.18,.67,pores.b+.5*pores.g+.28*rim);
          airFill=.06+.27*film+.64*rim;
          alpha=sheet.y*(.7+.48*film+.32*rim);
        }else if(web){
          float lace=smoothstep(.22,.57,pores.g+.32*pores.b+.17*rim);
          float fizz=smoothstep(.42,.76,pores.b+.24*pores.r);
          airFill=.31+.41*lace+.18*rim+.10*fizz;
          alpha=sheet.y*(.14+.87*lace+.54*rim+.17*fizz)*smoothstep(.0,.15,sheet.x);
        }else if(impact){
          float beads=smoothstep(.18,.62,pores.g+.21*pores.b);
          airFill=.63+.23*beads+.14*rim;
          alpha=sheet.y*smoothstep(.0,.21,sheet.x)*(.16*(1.-rim)+1.23*beads);
        }else{
          // The particle solver marks first contact and stretching. A
          // detached sheet transmits light until impact whitens the rim.
          float hit=smoothstep(.39,.74,sheet.z);
          float edge=sheet.x+.13*(pores.r-.5);
          float curl=smoothstep(.58,.83,edge)*(1.-smoothstep(.93,1.06,edge));
          float beads=smoothstep(.22,.66,.46*pores.g+.36*pores.b+.18*pores.r);
          float seam=curl*(.29+.71*beads);
          airFill=sat(.09+.31*seam+hit*(.46+.28*beads+.16*seam))*sat(foamAmount);
          alpha=sheet.y*smoothstep(.20,.39,sheet.x)*(.37+.27*seam+.36*airFill);
        }
        if(impact)airFill*=sat(foamAmount);
        if(alpha<.015)discard;
        vec3 eye=normalize(cameraPosition-point);
        float lit=visibility(point,vec3(0.,1.,0.));
        float through=pow(max(0.,dot(-eye,sun)),3.);
        float flash=pow(max(0.,dot(reflect(-eye,n),sun)),88.);
        vec3 body=vec3(.19,.64,.61)*(ambient+direct*lit*(.37+.8*through));
        vec3 airLight=(ambient+direct*lit*(.44+.4*abs(n.y)))*(.69+.48*pores.g);
        if(airborne){
          // A sheet can turn all the way over. Light the side facing
          // the eye, with skylight reaching into the sheltered folds.
          if(dot(n,eye)<0.)n=-n;
          float sky=.5+.5*n.y;
          float light=max(0.,dot(n,sun));
          float cavity=mix(.46,1.,sheet.x);
          vec3 diffuse=ambient*(.36+.59*sky)+direct*lit*(.055+.89*light);
          airLight=diffuse*cavity*(.74+.42*pores.g);
          body*=cavity*(.43+.57*light);
        }else if(meeting){
          // The underside is shaded by the lifted rim. Keep a broken
          // sunlit edge where the folded surface turns toward the light.
          float exposed=sat(abs(dot(n,sun))+.12*pores.b);
          body*=vec3(.78,.76,.69)*(.66+.48*exposed);
          airLight*=.72+.42*exposed+.2*rim;
        }
        vec3 color=mix(body,airLight,airFill)+direct*lit*flash*(1.28-.8*airFill);
        float opacity=.28+.39*airFill+(impact?.23:0.);
        gl_FragColor=vec4(storeLight(color),sat(alpha*(opacity+(meeting?.17:0.))));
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
    const { wave, blend = 0, i, fx, fz, basin, poolIndex: at } = node.c
    node.sand = basin && (basin === shore.sand || basin === shore.roaming) ? blend : 0
    node.speed = shore.velocityX[i] * fx + shore.velocityZ[i] * fz
    node.air = shore.foam[i]
    const h = blend === 1 ? 0 : seaLevel(wave, t, sample)
    const ocean = 1 - blend
    const level =
      node.sand && basin === shore.roaming
        ? basin.sample(basin.waterline, node.c.x, node.c.z)
        : node.sand
          ? basin.waterline[at]
          : shore.previousHeight[i]
    node.height = ocean * h + blend * level
    node.rate = blend === 1 ? 0 : ocean * (sample.rate - 0.145)
    node.energy = blend === 1 ? 0 : ocean * smooth(0.012, 0.094, sample.swell)
    // A high set curls over the deeper shelf. Use the actual incoming
    // height so the break can travel along the crest and fade at either end.
    const large = blend === 1 ? 0 : smooth(0.27, 0.44, Math.max(sample.swell, sample.setHeight))
    node.large = large * ocean
    const stage = blend === 1 ? 0 : sample.breakAge * (1 - large) + 3.1 * (wave[11] - 0.69) * large
    node.stage = stage * ocean
    if (!blend) return
    if (!node.sand) {
      node.rate += blend * ((shore.contact.signal[4 * i + 3] - 128) / 252 - 0.145)
      node.energy += (blend * shore.current[4 * i + 2]) / 255
      node.stage += 0.27 * blend
      return
    }
    // Track the advancing face in the same solved surface as buoyancy.
    // A growing crest pitches as its head fills the remaining column.
    // An old patch of whitewater alone cannot launch another sheet.
    const { depth, u, v, c } = basin.model
    const head = basin.crest[at],
      load = head / Math.max(0.04, depth[at]),
      breaking = basin.breaking[at]
    // The same steep rise on exposed sand is the advancing edge of
    // a bore. As the undisturbed column runs out, taper the overhang
    // into the foam already carried by the depth solver.
    const support = smooth(-0.046, 0.028 + 0.33 * head, -basin.base[at])
    node.rate += blend * (basin.rise[at] - 0.105)
    node.energy += blend * support * smooth(0.014, 0.069, head) * smooth(0.034, 0.47, breaking)
    node.stage += blend * (-0.12 + 0.34 * smooth(0.1, 0.46, load) + 0.28 * smooth(0.06, 0.57, breaking))
    node.large += blend * support * smooth(0.115, 0.27, head)
    node.air += blend * (c[at] - node.air)
    // Steer into a cross-current without flipping the fold backwards
    // when the uprush meets a faster draining sheet.
    const { roller } = basin
    let vx = u[at],
      vz = v[at]
    if (roller?.air[at]) {
      const follow = roller.follow(at)
      vx += follow * (roller.u[at] - vx)
      vz += follow * (roller.v[at] - vz)
    }
    const forward = vx * fx + vz * fz
    const side = vz * fx - vx * fz
    const turn = (blend * smooth(0, 0.32, forward) * side) / (0.45 + Math.abs(forward) + Math.abs(side))
    const norm = 1 / Math.sqrt(1 + turn * turn)
    node.dx = (fx - turn * fz) * norm
    node.dz = (fz + turn * fx) * norm
    node.speed += blend * (vx * node.dx + vz * node.dz - node.speed)
  }
  function edge(a, b, out, t, fade) {
    const f = a.rate / (a.rate - b.rate)
    const g = 1 - f
    const x = g * a.c.x + f * b.c.x,
      z = g * a.c.z + f * b.c.z
    const y = g * a.height + f * b.height
    const depth = y - g * a.c.y - f * b.c.y
    const forward = Math.max(0, g * a.speed + f * b.speed)
    // A faster section relative to the local shallow-water wave speed
    // pitches first. A neighbouring section can still show a clear face.
    const loading = smooth(0.23, 0.66, forward / Math.sqrt(gravity * Math.max(depth, 0.025)))
    const phase = Math.sin(2.4 * x + 0.86 * z - 1.15 * t) + 0.31 * Math.sin(6.2 * x - 2.4 * z + 2.6 * t)
    const sand = g * a.sand + f * b.sand
    const stage = g * a.stage + f * b.stage + 0.066 * (1 - sand) * phase + 0.12 * (loading - 0.5)
    const large = g * a.large + f * b.large
    const arc = smooth(-0.36, -0.04, stage) * (1 - smooth(0.42, 0.79, stage))
    const strength =
      (g * a.energy + f * b.energy) *
      smooth(0.026, 0.116, depth) *
      (1 - smooth(0.31 + 0.58 * large, 0.49 + 0.72 * large, depth))
    out.x = x
    out.y = y
    out.z = z
    out.dx = g * a.dx + f * b.dx
    out.dz = g * a.dz + f * b.dz
    // A loaded set can lose its head in the transition to the sand
    // solver before the ordinary shallow roller has finished turning.
    // Start its fall over the shelf while the incoming current supports it.
    const plunge = smooth(0.19, 0.59, large) * smooth(0.18, 0.55, loading)
    out.fold = smooth(-0.05 - 0.07 * plunge, 0.58 - 0.23 * plunge, stage)
    const gap = smooth(-1.22, 0.57, phase)
    out.alpha = fade * arc * (0.81 + 0.19 * gap) * smooth(0.07, 0.53, strength)
    // A loaded front steepens locally. Under a slower section the
    // trough stays visible, so the lip peels along the crest.
    const pitch = loading * smooth(0.09, 0.55, strength)
    const lift = (0.084 + 0.087 * large) * strength * arc * (0.72 + 0.28 * gap)
    out.height = Math.max(0, Math.min(depth * 0.49, lift * (1 + 0.18 * pitch)))
    // Let the forward current carry the lip during a fall of one lip
    // height. Backwash can stall that travel. Bound it on very thin sheets.
    out.carry = Math.min(forward, Math.sqrt(2 * gravity * out.height))
    const flight = out.fold * Math.sqrt((2 * out.height) / gravity)
    out.run = (1.22 + 0.16 * pitch - 0.48 * plunge * (1 - out.fold)) * out.height + out.carry * flight
    // Keep the shoulder high until the forward edge has run out.
    // The underside and the splash both meet the same ballistic tip.
    out.curl = pitch * out.fold
    // Only entrained air lifts the froth above the shoulder. Keep this
    // optical displacement out of the water level and impact energy.
    out.air = g * a.air + f * b.air
    out.head = (out.carry * out.carry) / (2 * gravity)
    out.loft = Math.min(0.028, 0.23 * out.height, out.air * out.head)
    const px = x + out.dx * out.run * reach[tip],
      pz = z + out.dz * out.run * reach[tip]
    // A steep front can be several lip heights below the crest. Drop
    // the tip to the local waterline instead of a fixed vertical offset.
    const below = out.height > 0.004 && out.fold > 0 ? shore.level(px, pz, t) : y
    out.drop = out.fold * out.fold * (0.63 * out.height + Math.max(0, y - below))
    out.below = below
    out.px = px
    out.pz = pz
  }
  function write(e, start) {
    for (let k = 0; k < rows; k++) {
      const s = k / (rows - 1)
      const run = reach[k] * (reach[k] < 0 ? e.height : e.run)
      const loft = k < tip ? e.loft * Math.max(0, rise[k] - fall[k]) : 0
      const pull = fall[k] * (1 - 0.58 * e.curl * (1 - fall[k]))
      const lift = e.height * rise[k] - e.drop * pull + loft
      pos.setXYZ(start + k, e.x + e.dx * run, e.y + lift, e.z + e.dz * run)
      film.setXYZ(start + k, s, e.alpha * (0.76 + 0.24 * e.air), -1 - e.fold)
    }
  }
  // The broad current map updates less often than the waterline. A
  // short-lived spill must be able to rise and collapse between uploads.
  function active(node) {
    const { basin, blend, poolIndex, i } = node.c
    if (basin && (basin === shore.sand || basin === shore.roaming)) {
      if (basin.breaking[poolIndex] > 0.034) return true
      if (blend === 1) return false
    }
    return shore.current[4 * i + 2] >= 22
  }
  // Track one representative falling tip per local break. This gives the
  // CPU wake a contact time without reading particles back from the GPU.
  function landTip(hit, t, collapse) {
    const age = t - hit.t
    const x = hit.x + age * hit.vx,
      z = hit.z + age * hit.vz
    const fall = age * (hit.down + 0.5 * gravity * age)
    const level = age > 0 ? shore.level(x, z, t) : hit.level
    if (hit.y - fall > level + 0.003) return
    hit.pending = false
    const power = Math.min(1, (hit.head + fall) / 0.15)
    // A rising face can catch a tip early. Carry some of that upward
    // motion into the spray or the advancing water swallows it at once.
    const rise = age > 0 ? (level - hit.level) / age : 0
    collapse(x, z, t, power, hit.vx, hit.vz, Math.min(1.5, Math.max(0, rise)), level)
  }
  function step(t, p, collapse, release) {
    count = 0
    frame++
    if (recent.length && recent.at(-1).t > t) recent.length = 0
    while (recent.length && t - recent[0].t > 0.38) recent.shift()
    if (collapse) {
      for (const hit of recent) if (hit.pending) landTip(hit, t, collapse)
    }
    for (const { x, z, a, b, c, d } of near(p)) {
      const r2 = (x - p.x) ** 2 + (z - p.z) ** 2
      if (r2 > 49 || !(active(a) || active(b) || active(c) || active(d))) continue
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
        (b.rate + c.rate - a.rate - d.rate) * a.dx + (c.rate + d.rate - a.rate - b.rate) * a.dz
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
      if (e.fold > 0.56 && e.alpha > 0.43 && e.height > 0.026) {
        const { px, pz } = e
        // Peel particles off the actual forward edge, including the
        // interval when the water underneath is still well below it.
        const tipY = e.y + e.height * rise[tip] - e.drop
        release?.(px, pz, e.height, e.dx, e.dz, e.fold, tipY, e.carry)
        if (
          collapse &&
          e.fold > 0.64 &&
          recent.length < 8 &&
          !recent.some((hit) => (hit.x - px) ** 2 + (hit.z - pz) ** 2 < 0.38)
        ) {
          const hit = {
            x: px,
            y: tipY,
            level: e.below,
            z: pz,
            t,
            vx: e.dx * e.carry,
            vz: e.dz * e.carry,
            down: Math.sqrt(2 * gravity * e.drop),
            head: e.drop + e.head,
            pending: true,
          }
          recent.push(hit)
          landTip(hit, t, collapse)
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
