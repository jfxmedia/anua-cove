import { rainFieldGLSL, rainBeamGLSL } from './shower-field.js'
import * as T from 'three'
import { cloudsGLSL } from './clouds.js'

// One fixed survey of the island and adjacent sea. Offscreen UV.y grows
// with world Z. Soften the outer band into the unobstructed distant sea.
const width = 224, height = 192, metres = 8
const extent = `vec2(${width * metres}.,${height * metres}.)`
const centre = 'vec2(256.,64.)'

export const cloudReceiver = `
uniform sampler2D cloudShade;
vec2 cloudChart(vec3 p){
 // Trace back to the same sea-level point along the light ray. Match
 // the dome's grazing-angle limit so the footprint stays finite at dusk.
 vec2 foot=p.xz-sun.xz*(p.y*inversesqrt(sun.y*sun.y+.012));
 return (foot-${centre})/${extent};
}
float cloudLight(vec3 p){
 vec2 q=cloudChart(p);
 float farSea=smoothstep(.40,.50,max(abs(q.x),abs(q.y)));
 return mix(textureLod(cloudShade,q+.5,0.).r,1.,farSea);
}
`

// Sample in the vertex stage on materials which already bind sixteen
// fragment textures. The finer foliage meshes sample after cutout instead.
export const cloudVertex = `
uniform vec3 sun;
varying float cloudBeam;
` + cloudReceiver

export function cloudShadows(u) {
  const map = new T.WebGLRenderTarget(width, height, {
    format: T.RedFormat, depthBuffer: false, generateMipmaps: false,
    minFilter: T.LinearFilter, magFilter: T.LinearFilter,
  })
  u.cloudShade = { value: map.texture }
  const scene = new T.Scene(), camera = new T.OrthographicCamera()
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute([-1,-1,0, 3,-1,0, -1,3,0], 3))
  const material = new T.ShaderMaterial({
    name: 'Moving cloud shadows',
    uniforms: u, defines: { CELESTIAL_DOME: 1, CLOUD_SHADOW: 1 },
    depthTest: false, depthWrite: false,
    vertexShader: `
varying vec2 chart;
void main(){
 chart=position.xy*.5;
 gl_Position=vec4(position,1.);
}`,
    fragmentShader: `
uniform highp sampler3D skyMap;
uniform vec3 sun,cloudOrigin;
varying vec2 chart;
float square(float x){return x*x;}
${cloudsGLSL}
${rainFieldGLSL}
${rainBeamGLSL}
void main(){
 vec2 offset=chart*${extent}+${centre}-cloudOrigin.xz;
 gl_FragColor=projectedCloud(sun,offset)*rainBeam(siteWeather(chart*${extent}+${centre}).x);
}`,
  })
  const mesh = new T.Mesh(geometry, material)
  mesh.frustumCulled = false
  scene.add(mesh)
  let time, hour
  return {
    render(renderer, nextHour) {
      // Even in free flight, the observer cancels out of the survey.
      if (time === u.t.value && hour === nextHour) return
      const previous = renderer.getRenderTarget()
      renderer.setRenderTarget(map)
      renderer.render(scene, camera)
      renderer.setRenderTarget(previous)
      time = u.t.value
      hour = nextHour
    },
    reset() { time = undefined },
    dispose() {
      map.dispose()
      material.dispose()
      geometry.dispose()
    },
  }
}
