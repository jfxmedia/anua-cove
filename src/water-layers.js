import * as T from 'three'
import { verticesPerPatch } from '../gpu/breaker-kernel.js'

const key = 'anua.waterLayers'
export const defaultLayers = Object.freeze({ surface: true, mesh: false, particles: false, particleEffects: true })

export function bindWaterLayers(get, storage, apply) {
  let saved
  try {
    saved = JSON.parse(storage?.getItem(key) ?? 'null')
  } catch {}
  const state = { ...defaultLayers }
  const markers = get('waterParticles')
  function update() {
    markers.disabled = !state.particleEffects
    markers.checked = state.particleEffects && state.particles
    apply(state)
  }
  for (const name of Object.keys(state)) {
    const input = name === 'particles' ? markers : get('water' + name[0].toUpperCase() + name.slice(1))
    if (typeof saved?.[name] === 'boolean') state[name] = saved[name]
    input.checked = state[name]
    input.onchange = () => {
      state[name] = input.checked
      update()
      try {
        storage?.setItem(key, JSON.stringify(state))
      } catch {}
    }
  }
  update()
}

// A regular indexed grid has three distinct corner labels on each triangle
// when labelled by (column - row) mod 3. A transition fan need not admit a
// consistent colouring. Only split conflicting corners in the small patch.
// Y is unused on the input plane. The wave shader replaces it with height.
export function patchCorners(capacity) {
  const corners = new Uint16Array(3)
  const copies = new Uint16Array(3 * capacity)
  return (geometry, count, end) => {
    const { position, bedProfile } = geometry.attributes
    const indices = geometry.index.array
    copies.fill(0, 0, count * 3)
    let next = count
    for (let j = 0; j < end; j += 3) {
      let used = 0
      // Prefer an existing label. Resolve the remaining corners on pass two.
      for (let k = 0; k < 3; k++) {
        const start = indices[j + k] * 3
        let color = 0
        while (color < 3 && (!copies[start + color] || (used & (1 << color)))) color++
        corners[k] = color
        if (color < 3) used |= 1 << color
      }
      for (let k = 0; k < 3; k++) {
        const i = indices[j + k]
        let color = corners[k]
        if (color === 3) {
          color = !(used & 1) ? 0 : !(used & 2) ? 1 : 2
          used |= 1 << color
          let dst = i
          if (copies[3 * i] || copies[3 * i + 1] || copies[3 * i + 2]) {
            dst = next++
            position.copyAt(dst, position, i)
            bedProfile.copyAt(dst, bedProfile, i)
          }
          position.setY(dst, color)
          copies[3 * i + color] = dst + 1
        }
        indices[j + k] = copies[3 * i + color] - 1
      }
    }
    return next
  }
}

export const cornerGLSL = `
varying vec3 corner;
vec3 cornerLabel(int id,int columns){
 int color=((id%columns)%3+3-(id/columns)%3)%3;
 return vec3(equal(ivec3(color),ivec3(0,1,2)));
}
`

export const meshGLSL = `
uniform bool showSurface,showMesh;
varying vec3 corner;
float meshLine(){
 if(!showMesh)return 0.;
 vec3 span=max(fwidth(corner),vec3(.00001));
 vec3 distancePx=corner/span;
 // A triangle narrower than a few pixels should not become solid ink.
 vec3 ink=(1.-smoothstep(.10,.83,distancePx))*(1.-smoothstep(.13,.43,span));
 return max(ink.x,max(ink.y,ink.z));
}
vec3 meshTint(vec3 color,float ink){
 return mix(color,vec3(.035,.84,.78),.76*ink);
}
vec4 wireOnly(float ink){
 if(ink<.26)discard;
 return vec4(vec3(.035,.84,.78)*(.54+.46*ink),1.);
}
`

// Share the real draw prefixes, including the post-cull foam instances
// and the GPU-written APIC buffers. No readback or particle copy.
export function particleMarkers(scene, params, { spray, caps, jetFoam, air, stream, haze, dew, sheet, breakers }) {
  const groups = []
  const center = new T.Vector3()
  function add(source, kind, color, field = 'position', extra, filter = 'true') {
    const g = new T.BufferGeometry()
    const a = source.geometry.attributes
    g.setAttribute('position', a[field])
    if (extra) g.setAttribute(extra, a[extra])
    const type = extra && ['', 'float', 'vec2', 'vec3'][a[extra].itemSize]
    const mat = new T.ShaderMaterial({
      uniforms: params,
      transparent: true,
      depthWrite: false,
      vertexShader: `
        uniform vec2 size;
        ${extra ? 'attribute ' + type + ' ' + extra + ';' : ''}
        void main(){
          vec4 p=projectionMatrix*viewMatrix*vec4(position,1.);
          float scale=size.y*projectionMatrix[1][1]/max(.02,p.w);
          gl_PointSize=clamp(size.y*.005,3.5,7.);
          if(p.w<=.035 || any(greaterThan(abs(p.xy),p.ww)) || !(${filter}))
            p=vec4(2.,2.,2.,1.);
          gl_Position=p;
        }`,
      fragmentShader: `
        uniform sampler2D depth;
        void main(){
          vec2 uv=gl_PointCoord*2.-1.;
          float r=dot(uv,uv);
          if(r>1. || gl_FragCoord.z>texelFetch(depth,ivec2(gl_FragCoord.xy),0).r)discard;
          gl_FragColor=vec4(mix(vec3(${color}),vec3(.065,.095,.14),smoothstep(.26,.68,r)),.96);
        }`,
    })
    const points = new T.Points(g, mat)
    points.name = 'Water markers · ' + kind
    points.renderOrder = 5
    points.visible = points.frustumCulled = false
    // A foam centre is inside its own opaque shell. Compare against
    // scenery in the fragment shader so that shell can't hide its marker.
    points.material.depthTest = false
    scene.add(points)
    groups.push({ source, points, kind })
  }
  add(caps, 'foam', '1.,.47,.05', 'parcel')
  add(jetFoam.surface, 'cascade foam', '1.,.47,.05', 'parcel')
  add(jetFoam.suds, 'plunge suds', '1.,.47,.05', 'parcel')
  add(jetFoam.bubbles, 'plunge air', '.24,.68,1.', 'parcel')
  add(haze, 'mist', '.97,.29,.95', 'center', 'state', 'p.w>.09 && state.x>0.')
  add(air, 'air', '.24,.68,1.', 'position', 'radius', 'abs(radius)*scale>.15 && p.w>.14')
  add(stream, 'stream', '.24,.68,1.', 'position', 'drop', 'drop.x*scale>.15 && drop.y>0.')
  add(dew, 'dew', '.24,.68,1.', 'position', 'bead',
    'bead.z*smoothstep(.30,1.52,bead.x*scale)*(1.-smoothstep(5.,10.,p.w))>=.016')
  add(spray, 'spray', '1.,.91,.14', 'position', 'radius', 'radius*scale>.21')
  // The shader catalogue uses the equivalent impact sheet layout with zero live patches.
  add(sheet, 'breakers', '.48,1.,.16', 'position', 'film', 'film.y>0.')

  function inView(attribute, count, view) {
    for (let i = 0; i < count; i++) {
      if (view.containsPoint(center.fromBufferAttribute(attribute, i))) return true
    }
    return false
  }
  return (enabled, view) => {
    for (const { source, points, kind } of groups) {
      points.visible = false
      if (!enabled || !source.visible) continue
      const g = source.geometry
      const position = points.geometry.attributes.position
      // Foam and GPU patches already have view-specific draw lists. Skip whole
      // offscreen groups of loose drops before drawing the remaining centres.
      const n = kind === 'breakers' ? (breakers?.count ?? 0) * verticesPerPatch
        : Math.min(position.count, g.instanceCount ?? g.drawRange.count)
      if (!n || (kind !== 'foam' && kind !== 'breakers' && !inView(position, n, view))) continue
      points.geometry.setDrawRange(0, n)
      points.visible = true
    }
  }
}
