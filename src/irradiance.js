// Only sky visibility, direction of the canopy opening and local occlusion.
// No time-indexed emissive or diffuse bounce data is part of the game.
import * as T from 'three'
import { layout, islandLayout, leafLayout } from './probe-layout.js'
import { uniform } from './atmosphere.js'
const { nx, nz, ny, pitch, origin } = layout
function volume(image, grid) {
  const { nx, nz, ny } = grid
  const shelter = grid === leafLayout
  const w = image.width,
    h = image.height
  if (shelter ? w !== nx * 4 || h !== (nz * ny) / 4 : w !== nx * 2 || h !== nz * ny)
    throw Error('Sky atlas does not fit this cove')
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  ctx.drawImage(image, 0, 0)
  const { data } = ctx.getImageData(0, 0, w, h)
  canvas.width = canvas.height = 1
  const samples = new Uint8Array(nx * nz * ny * (shelter ? 1 : 4))
  for (let i = 0; i < nx * ny * nz; i++) {
    if (shelter) {
      samples[i] = data[4 * i]
      continue
    }
    const j = 4 * (Math.floor(i / nx) * w + (i % nx)),
      o = 4 * i
    samples[o] = data[j]
    samples[o + 1] = data[j + 1]
    samples[o + 2] = data[j + 2]
    samples[o + 3] = data[j + 4 * nx]
  }
  const sky = new T.Data3DTexture(samples, nx, nz, ny)
  if (shelter) sky.format = T.RedFormat
  sky.minFilter = sky.magFilter = T.LinearFilter
  sky.needsUpdate = true
  return sky
}

export function irradiance(u, image, islandImage, shelterImage) {
  const sky = volume(image, layout)
  const island = volume(islandImage, islandLayout)
  const shelter = volume(shelterImage, leafLayout)
  u.leafShelter = uniform(shelter)
  u.canopyLight = uniform(sky)
  u.islandSky = uniform(island)
  return Object.freeze({
    mode: 'off',
    bytes: sky.image.data.byteLength + island.image.data.byteLength + shelter.image.data.byteLength,
    dispose() {
      sky.dispose()
      island.dispose()
      shelter.dispose()
    },
  })
}
export const probeVertex = `
#ifndef SUN_PASS
uniform highp sampler3D canopyLight,islandSky;
#ifdef FOLIAGE
uniform highp sampler3D leafShelter;
#endif
varying vec4 roomLight;
void incidentLight(vec3 p,vec3 n){
 vec3 dims=vec3(${nx}.,${nz}.,${ny}.);
 vec3 local=(p.xzy+.17*n.xzy-vec3(${origin.join(',')}))/${pitch};
 vec3 uv=(clamp(local,vec3(.0),dims-1.)+.5)/dims;
 float edge=max(abs(2.*uv.x-1.),abs(2.*uv.y-1.));
 float valid=(1.-smoothstep(.82,1.,edge))*(1.-smoothstep(.85,1.,uv.z));

 vec3 q=(p.xzy+.17*n.xzy-vec3(${islandLayout.origin.join(',')}))/${islandLayout.pitch.toFixed(1)};
 vec3 border=(q+.5)/vec3(${islandLayout.nx}.,${islandLayout.nz}.,${islandLayout.ny}.);
 vec4 wide=texture(islandSky,border);
 wide.yz-=vec2(128./255.);
 float outer=max(abs(2.*border.x-1.),abs(2.*border.y-1.));
 wide=mix(wide,vec4(1.,0.,0.,0.),max(smoothstep(.87,1.,outer),smoothstep(.8,1.,border.z)));
 roomLight=wide;
 if(valid>0.){
  vec4 sky=texture(canopyLight,uv);
  sky.yz-=vec2(128./255.);
  roomLight=mix(wide,sky,valid);
 }
 #ifdef FOLIAGE
  // Fade the short-range bake into the existing sky probes at its edges.
  vec3 cell=(p.xzy-vec3(${leafLayout.origin.join(',')}))/${leafLayout.pitch};
  vec3 at=(cell+.5)/vec3(${leafLayout.nx}.,${leafLayout.nz}.,${leafLayout.ny}.);
  vec3 rim=abs(2.*at-1.);
  float weight=1.-smoothstep(.88,1.,max(max(rim.x,rim.y),rim.z));
  if(weight>0.){
   float shelter=texture(leafShelter,at).r;
   // Count only the excess over the coarse occlusion, never multiply twice.
   roomLight.a+=.82*weight*max(0.,min(1.,1.36*shelter)-roomLight.a);
  }
 #endif
}
#endif
`
