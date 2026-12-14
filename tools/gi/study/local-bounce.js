import * as T from 'three'
import { land, clamp, smooth } from '../../../src/coast.js'
import { uniform } from '../../../src/atmosphere.js'

// Terrain heights and slopes at 18.75 cm spacing. Keep this independent
// of screen position so the beach continues to light a cliff behind us.
export function groundSurvey() {
  const w = 256,
    h = 192,
    s = 48 / w
  const heights = new Float32Array(w * h),
    data = new Uint8Array(w * h * 4)
  for (let z = 0; z < h; z++)
    for (let x = 0; x < w; x++) heights[x + w * z] = land((x + 0.5) * s - 24, (z + 0.5) * s - 12)
  const pack = (v) => Math.round(255 * clamp(v))
  for (let z = 0; z < h; z++)
    for (let x = 0; x < w; x++) {
      const j = x + z * w
      const dx = x > 0 && x + 1 < w ? (heights[j + 1] - heights[j - 1]) / (2 * s) : 0
      const dz = z > 0 && z + 1 < h ? (heights[j + w] - heights[j - w]) / (2 * s) : 0
      data[4 * j] = pack(0.5 - dx * 0.25)
      data[4 * j + 1] = pack(0.5 - dz * 0.25)
      data[4 * j + 2] = pack(
        1 - smooth(5.3, 7.6, (z + 0.5) * s - 12 + 0.25 * Math.abs((x + 0.5) * s - 24)),
      )
      data[4 * j + 3] = pack((heights[j] + 1) * 0.1)
    }
  const tex = new T.DataTexture(data, w, h)
  tex.minFilter = tex.magFilter = T.LinearFilter
  tex.needsUpdate = true
  return tex
}

// Align to the coarsest sampled mip so crossing a grid boundary does not
// change the footprint of any interior probe. Fade out at the perimeter.
export const groundAnchor = (x) => 2 * Math.round(x / 2)

const injection = `
uniform highp sampler2DShadow shadowTex,movingTex;
uniform sampler2D survey,shoreMap;
uniform vec2 groundCenter;
uniform mat4 lightVP;
uniform vec3 sun;
uniform float texel;
varying vec2 coord;
void main(){
 vec2 p=groundCenter+(coord-.5)*16.;
 vec2 uv=(p+vec2(24.,12.))/vec2(48.,36.);
 vec4 ground=texture2D(survey,uv);
 float y=ground.a*10.-1.;
 vec3 n=normalize(vec3(4.*ground.x-2.,1.,4.*ground.y-2.));
 vec3 q=(lightVP*vec4(vec3(p.x,y,p.y)+.018*n,1.)).xyz*.5+.5;
 q.z-=.00015;
 vec2 dx=vec2(texel*1.55,0.);
 float moving=.25*(texture(movingTex,q+dx.xyy)+texture(movingTex,q-dx.xyy)
                 +texture(movingTex,q+dx.yxy)+texture(movingTex,q-dx.yxy));
 float inside=1.-smoothstep(.45,.495,max(abs(q.x-.5),abs(q.y-.5)));
 float visible=min(texture(shadowTex,q),moving)*inside;
 vec4 wash=texture2D(shoreMap,uv*vec2(1.,.5));
 vec4 front=texture2D(shoreMap,uv*vec2(1.,.5)+vec2(.0,.5));
 vec3 albedo=mix(vec3(.105,.069,.037),vec3(.51,.435,.31),ground.b);
 albedo*=mix(vec3(1.),vec3(.50,.46,.42),wash.r);
 float pool=front.r*(1.-smoothstep(.00,.18,y));
 albedo=mix(albedo,vec3(.047,.106,.101),pool);
 albedo=mix(albedo,vec3(.63,.67,.64),wash.g*.48);
 float flux=visible*max(.0,dot(n,sun))*(1.-.94*wash.a);
 gl_FragColor=vec4(albedo*flux,ground.a);
}`

export function localBounce(u) {
  const surface = groundSurvey()
  const buffer = new T.WebGLRenderTarget(1, 1, {
    depthBuffer: false,
    generateMipmaps: true,
    minFilter: T.LinearMipmapLinearFilter,
    magFilter: T.LinearFilter,
  })
  u.groundCenter = uniform(new T.Vector2())
  // The window is snapped to full texels at every mip. Its blend follows
  // the unsnapped player so a stationary rock never changes weight in a step.
  u.groundFocus = uniform(new T.Vector2())
  u.groundLight = uniform(null)
  u.groundLod = uniform(0)
  const scene = new T.Scene(),
    camera = new T.Camera()
  const material = new T.ShaderMaterial({
    uniforms: {
      survey: uniform(surface),
      shoreMap: u.shoreMap,
      lightVP: u.lightVP,
      sun: u.sun,
      texel: u.texel,
      shadowTex: u.shadowTex,
      movingTex: u.movingTex,
      groundCenter: u.groundCenter,
    },
    depthTest: false,
    depthWrite: false,
    vertexShader: 'varying vec2 coord;void main(){coord=uv;gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader: injection,
  })
  const plane = new T.Mesh(new T.PlaneGeometry(2, 2), material)
  plane.frustumCulled = false
  scene.add(plane)
  let updates = 0
  return {
    get target() {
      return buffer
    },
    get updates() {
      return updates
    },
    get center() {
      return u.groundCenter.value
    },
    render(renderer, player) {
      if (u.giVariant.value <= 0) {
        u.groundLight.value = null
        return
      }
      const width = u.giVariant.value === 2 ? 128 : 64
      if (width !== buffer.width) buffer.setSize(width, width)
      u.groundCenter.value.set(groundAnchor(player.x), groundAnchor(player.z))
      u.groundFocus.value.set(player.x, player.z)
      u.groundLod.value = Math.log2(width / 16)
      renderer.setRenderTarget(buffer)
      renderer.render(scene, camera)
      u.groundLight.value = buffer.texture
      updates++
    },
    dispose() {
      plane.geometry.dispose()
      material.dispose()
      surface.dispose()
      buffer.dispose()
    },
  }
}
