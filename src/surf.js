import * as T from 'three'
import { islandWaves, outerWave, islandWaveGLSL, fieldWidth } from './island-waves.js'
import { channelBounds } from './spring-layout.js'
import { longWave, setsGLSL, writeSetClock } from './sets.js'
import { train, sandBounds, poolBounds, seaGrid, swellBands, shortBands } from './wave-layout.js'
import { land, smooth, clamp } from './coast.js'
// Reference plane waves for standalone physics, before the cove is loaded.
export const bands = [
  [0.149, 0.09, 1.035, 1.77, 0],
  [0.057, -0.248, 0.82, 1.31, 1.3],
  [0.032, 0.46, 1.62, 2.35, 0.7],
  [0.016, -0.91, 2.44, 3.18, 2.1],
  [0.009, 1.87, 3.34, 4.66, -0.2],
]
const { width: w, height: h, dx } = seaGrid
const trainLength = train.stride * h
let ca = 0,
  sa = 0,
  cb = 0,
  sb = 0
let field = null,
  stamp = NaN,
  windC = 0,
  windS = 0,
  capC = 0,
  capS = 0
const cs = new Float64Array(3),
  ss = new Float64Array(3)
// Two unused alpha lanes in the existing wave texture. In the cove,
// measure travel time back to the last flooded sill along each transect.
// A slow crest advancing over flat sand can be well past its supply even
// at modest elevations. Derive this once from the same arrival chart.
const heights = new Uint8Array(w * h)
const delays = new Uint8Array(w * h)
let survey
export function setSwellField(bytes) {
  if (bytes && bytes.length !== w * h * 12) throw Error('Incorrect swell field size')
  field = bytes
  if (!bytes || survey === bytes) return
  survey = bytes
  for (let i = 0; i < w; i++) {
    const x = seaGrid.x + (i + 0.5) * dx
    let supply = 0
    for (let k = i; k < w * h; k += w) {
      const bed = land(x, seaGrid.z + (Math.floor(k / w) + 0.5) * dx)
      const at = 6 * w * h + k * 3
      const time = (256 * bytes[at] + bytes[at + 1]) / 3072
      if (bed < -0.055) supply = time
      heights[k] = Math.round(clamp((bed + 0.08) / 0.51) * 255)
      delays[k] = Math.round(clamp((time - supply) / 4) * 255)
    }
  }
}
export function installWaves(texture) {
  const im = texture.image
  if (im.width !== w || im.height !== h * 4) throw Error('Wrong wave atlas')
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = im.height
  const ctx = canvas.getContext('2d')
  ctx.drawImage(im, 0, 0)
  const data = ctx.getImageData(0, 0, w, h * 4).data
  const b = new Uint8Array(w * h * 12)
  for (let j = 0, i = 0; j < b.length; j += 3, i += 4) {
    b[j] = data[i]
    b[j + 1] = data[i + 1]
    b[j + 2] = data[i + 2]
  }
  canvas.width = canvas.height = 1
  setSwellField(b)
  if (fieldWidth !== w) throw Error('Wrong island wave width')
  const packed = new Uint8Array(w * (4 * h + w) * 4)
  packed.set(data)
  for (let i = 0; i < w * h; i++) {
    packed[4 * i + 3] = heights[i]
    packed[4 * (i + w * h) + 3] = delays[i]
  }
  packed.set(islandWaves(), data.length)
  const map = new T.DataTexture(packed, w, 4 * h + w)
  map.minFilter = map.magFilter = T.LinearFilter
  map.needsUpdate = true
  return map
}
function clock(t) {
  if (t === stamp) return
  stamp = t
  ca = Math.cos(0.49 * t)
  sa = Math.sin(0.49 * t)
  cb = Math.cos(-0.838 * t)
  sb = Math.sin(-0.838 * t)
  windC = shortBands[0][0] * Math.cos(3.18 * t)
  windS = shortBands[0][0] * Math.sin(3.18 * t)
  capC = shortBands[1][0] * Math.cos(4.66 * t)
  capS = shortBands[1][0] * Math.sin(4.66 * t)
  for (let k = 0; k < 3; k++) {
    const angle = t * swellBands[k][3]
    cs[k] = Math.cos(angle)
    ss[k] = Math.sin(angle)
  }
}
function interp(i, u, v) {
  const a = i + 3 * w
  return (
    (((field[i] - 128) * (1 - u) + (field[i + 3] - 128) * u) * (1 - v) +
      ((field[a] - 128) * (1 - u) + (field[a + 3] - 128) * u) * v) /
    80
  )
}
// Cache the six coefficients and the two short-wave phases at fixed cells.
// The spectral response includes both the transmitted and returning waves.
export const waveStride = 18
function surveyAt(a, k, u, v) {
  return ((1 - u) * a[k] + u * a[k + 1]) * (1 - v) + ((1 - u) * a[k + w] + u * a[k + w + 1]) * v
}
export function coefficients(x, z, out = new Float32Array(waveStride)) {
  const px = clamp((x - seaGrid.x) / dx - 0.5, 0, w - 1.001),
    pz = clamp((z - seaGrid.z) / dx - 0.5, 0, h - 1.001)
  const i = 3 * ((pz | 0) * w + (px | 0)),
    u = px % 1,
    v = pz % 1
  const edge = Math.min(24 - Math.abs(x), z + 12, 6 - z)
  const blend = smooth(0.3, 1.7, edge)
  const pathBlend = blend * (1 - smooth(14.5, 17.7, Math.abs(x)))
  for (let j = 0; j < 3; j++) {
    const [a, kx, kz, , phase] = swellBands[j],
      p = kx * x + kz * z + phase
    out[j] = a * (interp(i + j, u, v) * blend + (blend === 1 ? 0 : (1 - blend) * Math.sin(p)))
    out[j + 3] =
      a * (interp(i + 3 * w * h + j, u, v) * blend + (blend === 1 ? 0 : (1 - blend) * Math.cos(p)))
  }
  const s = -0.91 * x + 2.44 * z + 2.1,
    c = 1.87 * x + 3.34 * z - 0.2
  out[6] = Math.sin(s)
  out[7] = Math.cos(s)
  out[8] = Math.sin(c)
  out[9] = Math.cos(c)
  const j = i + 6 * w * h
  outerWave(x, z, out)
  const outside = out[10]
  if (pathBlend > 0) {
    const bed = surveyAt(heights, i / 3, u, v) * 0.002 - 0.08
    const lag = surveyAt(delays, i / 3, u, v) * (4 / 255)
    out[16] += (bed - out[16]) * pathBlend
    out[17] += (lag - out[17]) * pathBlend
  }
  const inner = (256 * interp(j, u, v) * 80 + interp(j + 1, u, v) * 80 + 32896) / 3072 - 4
  out[10] = outside + (inner - outside) * pathBlend
  out[11] = out[11] * (1 - pathBlend) + (pathBlend * (128 + 80 * interp(j + 2, u, v))) / 255
  const tau = train.advance - out[10]
  const along = x + smooth(16, 36, Math.abs(x)) * 12.6 * Math.sin(0.05 * z)
  const m = 0.462 * along + 0.49 * tau,
    n = 1.063 * along - 0.838 * tau
  out[12] = Math.sin(m)
  out[13] = Math.cos(m)
  out[14] = Math.sin(n)
  out[15] = Math.cos(n)
  return out
}
const scratch = new Float32Array(waveStride)
const setInfo = {}
export function cachedSample(x, z, out) {
  return field ? coefficients(x, z, out) : null
}
// A group travels with its own timing and angle. Delay all three
// quantities together so a growing white rim never outruns the ridge.
const trainOffset = 9 * w * h
export function seaLevel(coeff, t, extra) {
  clock(t)
  let y = 0,
    rate = 0
  for (let i = 0; i < 3; i++) {
    y += coeff[i] * cs[i] - coeff[i + 3] * ss[i]
    rate -= (coeff[i] * ss[i] + coeff[i + 3] * cs[i]) * swellBands[i][3]
  }
  const departure = t - coeff[10] + train.advance
  const m = coeff[12] * ca + coeff[13] * sa,
    n = coeff[14] * cb + coeff[15] * sb
  const shape = coeff[11]
  const stamp = (departure + 0.176 * m + 0.058 * n) * train.rate
  const whole = Math.floor(stamp),
    part = stamp - whole
  const sample = whole - Math.floor(whole / trainLength) * trainLength
  const k = trainOffset + 3 * (sample + Math.floor(sample / train.stride))
  const broad = (field[k] + part * (field[k + 3] - field[k]) - 128) / 1024
  const lip = (field[k + 1] + part * (field[k + 4] - field[k + 1]) - 128) / 1024
  const gain = (0.95 + 0.22 * m - 0.15 * n) * (0.89 + 0.67 * shape)
  const roll = gain * (broad + (lip - broad) * shape)
  if (extra) {
    extra.rate = rate + (gain * (field[k + 2] + part * (field[k + 5] - field[k + 2]) - 128)) / 140
    extra.background = y
  }
  const info = extra || setInfo
  if (!extra) info.rate = 0
  const surge = longWave(departure + 0.067 * m, shape, n, info, coeff[17])
  const level =
    y + roll + surge + coeff[6] * windC - coeff[7] * windS + coeff[8] * capC - coeff[9] * capS
  if (extra) extra.swell = roll + surge
  const d = level - coeff[16]
  if (d <= 0 || coeff[16] <= 0 || !info.spent) return level
  const loss = info.spent * smooth(0, 0.085, coeff[16])
  const thin = 0.016 / (0.016 + d)
  if (extra) {
    extra.rate *= 1 - loss * (1 - thin * thin)
    extra.swell *= 1 - loss * (1 - thin)
  }
  return level - d * loss * (1 - thin)
}
export function tide(x, z, t) {
  if (field) return seaLevel(coefficients(x, z, scratch), t)
  let y = 0
  for (let i = 0; i < bands.length; i++) {
    const b = bands[i],
      s = Math.sin(b[1] * x + b[2] * z - b[3] * t + b[4])
    y += b[0] * (s + (i === 0 ? 0.24 * (2 * s * s - 1) : 0))
  }
  return y
}
export function breakerStrength(swell, rise, depth, bed) {
  return (
    smooth(0.014, 0.075, swell) *
    smooth(-0.085, 0.225, rise) *
    smooth(0.01, 0.08, depth) *
    (1 -
      smooth(
        0.06 + 1.32 * Math.min(0.124, swell),
        0.22 + 3.35 * Math.min(0.124, swell),
        Math.max(0, -bed),
      ))
  )
}

const v3 = (i) => 'vec3(' + swellBands.map((b) => b[i].toFixed(6)).join(',') + ')'
const vector = (x, y) => 'vec2(' + x.toFixed(7) + ',' + y.toFixed(7) + ')'
export const wavesGLSL = `
${setsGLSL}
const vec2 poolOffset=${vector(-poolBounds.left, -poolBounds.south)},poolSize=${vector(poolBounds.width, poolBounds.span)};
const vec2 sandOffset=${vector(-sandBounds.left, -sandBounds.south)},sandSize=${vector(sandBounds.width, sandBounds.span)};
const vec2 atlasSize=vec2(poolSize.x+sandSize.x,poolSize.y);
uniform sampler2D waveMap,poolMap;
${islandWaveGLSL}
const float springWidth=${channelBounds.width / channelBounds.dx}.;
const vec2 springOrigin=${vector(channelBounds.left, channelBounds.south)};
float channelMix(vec2 p){
 vec2 a=p-springOrigin,b=${vector(channelBounds.width, channelBounds.span)}-a;
 return smoothstep(-4.48,-1.3,p.y+3.*smoothstep(8.15,13.,p.x))*smoothstep(.0,1.18,min(min(a.x,b.x),b.y));
}
vec4 springAt(vec2 p){
 vec2 dims=vec2(textureSize(poolMap,0));
 vec2 at=clamp((p-springOrigin)/${channelBounds.dx},vec2(.5),vec2(springWidth-.5,${channelBounds.span / channelBounds.dx}.-.5));
 return textureLod(poolMap,(at+vec2(dims.x-springWidth,0.))/dims,0.);
}
vec2 basinUV(vec2 xy){
 float w=float(textureSize(poolMap,0).x);
 return xy/atlasSize*vec2(1.-springWidth/w,1.);
}
bool sandy(vec2 p){return p.x>=-sandOffset.x;}
float poolMix(vec2 p){
 bool s=sandy(p);
 vec2 a=p+(s?sandOffset:poolOffset),b=(s?sandSize:poolSize)-a;
 float margin=min(min(a.x,a.y),min(b.x,b.y));
 if(margin<=0.)return 0.;
 if(s){
   float u=(p.x+1.57)/2.08,v=(p.y-.64+.096*u-.12*sin(4.5*u))/1.45;
   return 1.-smoothstep(.29,1.,u*u+v*v);
 }
 float bend=.8+.14*cos(1.96*p.x+1.53*p.y)+.08*sin(2.53*p.y-.62*p.x);
 vec2 mask=smoothstep(vec2(${poolBounds.outer}),vec2(${poolBounds.feather})+vec2(.45,.31),min(a,b)*bend);
 return mask.x*mask.y;
}
vec4 basin(vec2 p){
 vec2 xy=sandy(p)?vec2(poolSize.x,0.)+(p+sandOffset)/vec2(3.,4.):(p+poolOffset)/vec2(3.,4.);
 return textureLod(poolMap,basinUV(xy),0.);
}
vec4 raftField(vec2 p){
 bool s=sandy(p);
 vec2 uv=p+(s?sandOffset:poolOffset);
 vec2 xy=uv*vec2(1.,.75)+vec2(s?poolSize.x:0.,(s?sandSize.y:poolSize.y)*.25);
 return textureLod(poolMap,basinUV(xy),0.);
}
vec3 seaPulse(vec2 p,float tm){
 float channel=channelMix(p);
 float weight=channel>0.?channel:poolMix(p);
 float local=0.;
 if(weight>0.){
   local=dot(channel>0.?springAt(p).rg:basin(p).rg,vec2(65280.,255.))/32768.-1.;
   if(weight==1.)return vec3(local,0.,0.);
 }
 vec2 st=(p+vec2(24.,12.))/vec2(48.,18.);
 float edge=min(24.-abs(p.x),min(12.+p.y,6.-p.y));
 float tile=smoothstep(.3,1.7,edge);
 vec3 a,b;
 float arrival=(p.y+12.)/3.15+.037*p.x;
 float pathBlend=tile*(1.-smoothstep(14.5,17.7,abs(p.x)));
 float shoal=0.;
 vec2 supply=vec2(-1.,0.);
 if(pathBlend<1. && (abs(p.x)>=12.||p.y<=-8.||p.y>=14.) && abs(p.x)<63. && p.y>-43. && p.y<83.){
   vec4 chart=islandPath(p);
   arrival=dot(chart.rg,vec2(65280.,255.))*(64./65535.)-16.;
   shoal=chart.b;
   float bed=7.*chart.a-6.;
   supply=vec2(bed,max(0.,6.*(bed+.055)));
 }
 if(tile>0.){
   float part=${h}./float(textureSize(waveMap,0).y);
   vec2 uv=st*vec2(1.,part);
   vec4 bandA=textureLod(waveMap,uv,.0),bandB=textureLod(waveMap,uv+vec2(.0,part),.0);
   a=(bandA.rgb*255.-128.)/80.;
   b=(bandB.rgb*255.-128.)/80.;
   supply=mix(supply,vec2(bandA.a*.51-.08,bandB.a*4.),pathBlend);
   vec3 path=textureLod(waveMap,uv+vec2(.0,2.*part),.0).rgb;
   arrival=mix(arrival,dot(path.rg,vec2(65280.,255.))/3072.-4.,pathBlend);
   shoal=mix(shoal,path.b,pathBlend);
 }else{a=vec3(0.);b=vec3(0.);}
 if(tile<1.){
   vec3 phase=p.x*${v3(1)}+p.y*${v3(2)}+${v3(4)};
   a=mix(sin(phase),a,tile);
   b=mix(cos(phase),b,tile);
 }
 vec3 omega=${v3(3)},theta=tm*omega;
 vec3 co=cos(theta)*${v3(0)},si=sin(theta)*${v3(0)};
 float h=dot(a,co)-dot(b,si);
 float r=-dot(a*si+b*co,omega);
 float ch=${shortBands[0][0]}*sin(dot(p,vec2(-.91,2.44))+2.1-3.18*tm)+${shortBands[1][0]}*sin(dot(p,vec2(1.87,3.34))-.2-4.66*tm);
 float tau=tm-arrival+${train.advance};
 float along=p.x+smoothstep(16.,36.,abs(p.x))*12.6*sin(.05*p.y);
 vec2 meander=sin(vec2(.462,1.063)*along+vec2(.49,-.838)*tau);
 float frame=(tau+dot(meander,vec2(.176,.058)))*${train.rate}.;
 float row=floor(frame/${train.stride}.);
 vec2 coord=vec2(frame-row*${train.stride}.,mod(row,${h}.)+${3 * h}.);
 vec3 line=textureLod(waveMap,(coord+.5)/vec2(textureSize(waveMap,0)),0.).rgb*255.-128.;
 float gain=(.95+dot(meander,vec2(.22,-.15)))*(.89+.67*shoal);
 vec3 setWave=longWave(tau+.067*meander.x,shoal,meander.y,supply.y);
 float roller=gain*mix(line.r,line.g,shoal)/1024.+setWave.x;
 vec3 raw=vec3(h+roller+ch,roller,r+gain*line.b/140.+setWave.y);
 float d=raw.x-supply.x;
 if(d>0. && supply.x>0. && setWave.z>0.){
   float loss=setWave.z*smoothstep(.0,.085,supply.x);
   float thin=.016/(.016+d);
   raw.x-=d*loss*(1.-thin);
   raw.yz*=1.-loss*(1.-vec2(thin,thin*thin));
 }
 return mix(raw,vec3(local,0.,0.),weight);
}
vec2 seaGradient(vec2 p,float tm){
 const vec2 dx=vec2(.122,0.);
 return vec2(seaPulse(p+dx,tm).x-seaPulse(p-dx,tm).x,seaPulse(p+dx.yx,tm).x-seaPulse(p-dx.yx,tm).x)/(.244);
}
float breakerStrength(vec3 pulse,float column,float bed){
 return smoothstep(.014,.075,pulse.y)*smoothstep(-.085,.225,pulse.z)*smoothstep(.01,.08,column)*(1.-smoothstep(.06+1.32*min(.124,pulse.y),.22+3.35*min(.124,pulse.y),max(0.,-bed)));
}
`

export function waveTrain() {
  return field?.subarray(trainOffset)
}
export function waveClock(t, f) {
  clock(t)
  f[0] = t
  f[1] = ca
  f[2] = sa
  f[3] = cb
  f[4] = sb
  f[5] = windC
  f[6] = windS
  f[7] = capC
  f[8] = capS
  f.set(cs, 9)
  f.set(ss, 12)
  for (let i = 0; i < 3; i++) f[15 + i] = swellBands[i][3]
  f[18] = train.advance
  f[19] = train.rate
  f[20] = trainLength
  f[21] = train.stride
  writeSetClock(t, f, 22)
}
