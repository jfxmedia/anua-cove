// Only sky visibility, direction of the canopy opening and local occlusion.
// No time-indexed emissive or diffuse bounce data is part of the game.
import * as T from 'three'
import { layout } from './probe-layout.js'
import { uniform } from './atmosphere.js'
const { nx, nz, ny, pitch, origin } = layout
export function irradiance(u, image) {
  const w = image.width,
    h = image.height
  if (w !== nx * 2 || h !== nz * ny) throw Error('Sky atlas does not fit this cove')
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  ctx.drawImage(image, 0, 0)
  const { data } = ctx.getImageData(0, 0, w, h)
  canvas.width = canvas.height = 1
  const samples = new Uint8Array(nx * nz * ny * 4)
  for (let i = 0; i < nx * ny * nz; i++) {
    const j = 4 * (Math.floor(i / nx) * w + (i % nx)),
      o = 4 * i
    samples[o] = data[j]
    samples[o + 1] = data[j + 1]
    samples[o + 2] = data[j + 2]
    samples[o + 3] = data[j + 4 * nx]
  }
  const sky = new T.Data3DTexture(samples, nx, nz, ny)
  sky.minFilter = sky.magFilter = T.LinearFilter
  sky.needsUpdate = true
  u.canopyLight = uniform(sky)
  return Object.freeze({ mode: 'off', bytes: samples.byteLength, dispose: () => sky.dispose() })
}
export const probeVertex = `
#ifndef SUN_PASS
uniform highp sampler3D canopyLight;
varying vec4 roomLight;
void incidentLight(vec3 p,vec3 n){
 vec3 dims=vec3(${nx}.,${nz}.,${ny}.);
 vec3 local=(p.xzy+.17*n.xzy-vec3(${origin.join(',')}))/${pitch};
 vec3 uv=(clamp(local,vec3(.0),dims-1.)+.5)/dims;
 float edge=max(abs(2.*uv.x-1.),abs(2.*uv.y-1.));
 float valid=(1.-smoothstep(.82,1.,edge))*(1.-smoothstep(.85,1.,uv.z));
 vec4 sky=texture(canopyLight,uv);
 sky.yz-=vec2(128./255.);
 roomLight=mix(vec4(1.,0.,0.,0.),sky,valid);
}
#endif
`
