import * as T from 'three'
import { layout, islandLayout, leafLayout, bounceLayout } from './probe-layout.js'
import { crownCover, climateGLSL } from './crown-cover.js'
import { wrapHour } from './day.js'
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

// The existing sky visibility and shelter volumes always stay active.
// Only the temporary comparison needs the extra light transport texture.
export function bounceTime(hour) {
  return (wrapHour(hour - bounceLayout.start) % 12) / bounceLayout.step
}
// The opaque PNG stores RGB energy and XYZ direction in adjacent half-rows.
// Reuse the decoded RGBA buffer: put X in energy's free alpha and put both
// keys' YZ in the other half. Forward order leaves the next key untouched.
// The GPU can now filter both axes in three total reads including energy.
export function packBounce(pixels) {
  const { nx, ny, nz, keys } = bounceLayout
  const half = 4 * nx
  const stride = 2 * half * ny * nz
  if (pixels.length !== keys * stride) throw Error('Unexpected bounce atlas size')
  for (let k = 0; k < keys; k++) {
    const step = k + 1 < keys ? stride : 0
    for (let row = k * stride; row < (k + 1) * stride; row += 2 * half) {
      for (let i = row + half; i < row + 2 * half; i += 4) {
        const nextY = pixels[i + step + 1]
        const nextZ = pixels[i + step + 2]
        pixels[i - half + 3] = pixels[i]
        pixels[i] = pixels[i + 1]
        pixels[i + 1] = pixels[i + 2]
        pixels[i + 2] = nextY
        pixels[i + 3] = nextZ
      }
    }
  }
  return pixels
}
async function loadBounce() {
  const file = 'gi-island.png'
  const image = await new T.ImageLoader().loadAsync(globalThis.anuaFiles?.[file] || './assets/' + file)
  const { nx, ny, nz, keys } = bounceLayout
  if (image.width !== nx * 2 * keys || image.height !== ny * nz)
    throw Error('Unexpected bounce atlas dimensions')
  const c = document.createElement('canvas')
  c.width = image.width
  c.height = image.height
  const ctx = c.getContext('2d')
  ctx.drawImage(image, 0, 0)
  const pixels = ctx.getImageData(0, 0, c.width, c.height).data
  c.width = c.height = 1
  const atlas = new T.Data3DTexture(packBounce(new Uint8Array(pixels.buffer)), 2 * nx, nz, ny * keys)
  atlas.minFilter = atlas.magFilter = T.LinearFilter
  atlas.needsUpdate = true
  return atlas
}

export function irradiance(u, image, islandImage, shelterImage) {
  const sky = volume(image, layout)
  const island = volume(islandImage, islandLayout)
  const shelter = volume(shelterImage, leafLayout)
  u.leafShelter = uniform(shelter)
  u.canopyLight = uniform(sky)
  u.islandSky = uniform(island)
  const crowns = crownCover()
  u.ridgeCover = uniform(crowns.texture)
  u.bounceMap = uniform(null)
  u.bounceKey = uniform(-1)
  let loaded = null
  let enabled = false
  return Object.freeze({
    stampCrown: crowns.stamp,
    finishCanopy: crowns.finish,
    get mode() {
      return enabled ? 'on' : 'off'
    },
    get bytes() {
      return (
        sky.image.data.byteLength +
        island.image.data.byteLength +
        shelter.image.data.byteLength +
        crowns.texture.image.data.byteLength +
        (loaded?.image.data.byteLength ?? 0)
      )
    },
    get available() {
      return !!loaded
    },
    async prepareBounce() {
      // Keep a previously loaded map resident for instant A/B comparisons.
      loaded = await loadBounce()
      u.bounceMap.value = loaded
    },
    toggle() {
      if (loaded) enabled = !enabled
    },
    update(hour) {
      const previous = u.bounceKey.value >= 0
      u.bounceKey.value = enabled ? bounceTime(hour) : -1
      return enabled !== previous
    },
    dispose() {
      loaded?.dispose()
      sky.dispose()
      island.dispose()
      shelter.dispose()
      crowns.texture.dispose()
    },
  })
}
export const probeVertex = `
#ifndef SUN_PASS
uniform highp sampler3D canopyLight,islandSky;
${climateGLSL}
#ifdef FOLIAGE
uniform highp sampler3D leafShelter;
#endif
#if defined(FOLIAGE) || defined(WOOD) || defined(BARK) || defined(MOSS) || defined(ROOTS) || defined(GROUND)
varying float leafMoisture;
#endif
varying vec4 roomLight;
uniform highp sampler3D bounceMap;
uniform float bounceKey;
varying vec3 bounceEnergy,bounceAxis;
// X and Z are the horizontal axes. Adjacent height slices contain the
// nine lighting times. Clamp to texel centers before packing each lookup.
void bouncedLight(vec3 at,float borderFade){
 bounceEnergy=vec3(0.);
 bounceAxis=vec3(0.);
 if(bounceKey<0.||borderFade>=1.)return;
 vec3 dims=vec3(${bounceLayout.nx}.,${bounceLayout.nz}.,${bounceLayout.ny}.);
 vec3 uv=(clamp(at,vec3(0.),dims-1.)+.5)/dims;
 const float stepZ=1./${bounceLayout.keys}.;
 uv.x*=.5;
 uv.z=(floor(bounceKey)+uv.z)*stepZ;
 vec4 first=texture(bounceMap,uv);
 vec4 yz=texture(bounceMap,uv+vec3(.5,0.,0.));
 float f=fract(bounceKey);
 vec4 second=first;
 if(f>0.)second=texture(bounceMap,uv+vec3(0.,0.,stepZ));
 vec3 a=2.*vec3(first.a,yz.xy)-1.;
 vec3 b=2.*vec3(second.a,yz.zw)-1.;
 vec3 lo=first.rgb*first.rgb*(1.-f);
 vec3 hi=second.rgb*second.rgb*f;
 // Blend in linear energy. Near-dark probes must not steer the brighter key.
 const vec3 luma=vec3(.2126,.7152,.0722);
 float x=dot(lo,luma),y=dot(hi,luma);
 bounceAxis=(a*x+b*y)/max(.0001,x+y);
 bounceEnergy=.4*(lo+hi)*(1.-borderFade);
}
void incidentLight(vec3 p,vec3 n){
 vec3 dims=vec3(${nx}.,${nz}.,${ny}.);
 vec3 local=(p.xzy+.17*n.xzy-vec3(${origin.join(',')}))/${pitch};
 vec3 uv=(clamp(local,vec3(.0),dims-1.)+.5)/dims;
 float edge=max(abs(2.*uv.x-1.),abs(2.*uv.y-1.));
 float valid=(1.-smoothstep(.82,1.,edge))*(1.-smoothstep(.85,1.,uv.z));

 vec3 q=(p.xzy+.17*n.xzy-vec3(${islandLayout.origin.join(',')}))/${islandLayout.pitch.toFixed(1)};
 vec3 border=(q+.5)/vec3(${islandLayout.nx}.,${islandLayout.nz}.,${islandLayout.ny}.);
 float outer=max(abs(2.*border.x-1.),abs(2.*border.y-1.));
 float fade=max(smoothstep(.87,1.,outer),smoothstep(.8,1.,border.z));
 // The local bake fully replaces the island probes in its interior.
 // Keep both inputs throughout the blend and the GI coordinates everywhere.
 vec4 wide=vec4(1.,0.,0.,0.);
 if(valid<1. && fade<1.){
  wide=texture(islandSky,border);
  wide.yz-=vec2(128./255.);
 }
 #if defined(FOLIAGE) || defined(WOOD) || defined(BARK) || defined(MOSS) || defined(ROOTS) || defined(GROUND)
  vec4 climate=forestClimate(p.xz);
  leafMoisture=climate.a*mix(.31,1.,climate.r)*smoothstep(-1.2,4.,climate.g-p.y);
 #endif
 if(valid<1. && fade>0.){
  #if !defined(FOLIAGE) && !defined(WOOD) && !defined(BARK) && !defined(MOSS) && !defined(ROOTS) && !defined(GROUND)
   vec4 climate=forestClimate(p.xz);
  #endif
  float cover=climate.r*smoothstep(0.,7.,climate.g-p.y);
  wide=mix(wide,vec4(1.-.72*cover,0.,0.,0.),fade);
 }
 bouncedLight(q,fade);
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
