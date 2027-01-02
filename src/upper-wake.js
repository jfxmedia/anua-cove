import { stageDrop, upperStageGLSL } from './upper-grade.js'
import { DataTexture } from 'three'
import { creekAt, creekGravel } from './jungle-creek.js'
import { course } from './upper-course.js'
import { obstacles } from './upper-obstacles.js'
import { touchesWood } from './upper-rapids.js'

// The pressure grid travels well beyond the falls atlas. Store only each
// occupied column's narrow Z interval, including a dry sample at both ends.
// A single static chart serves both the 32 m ripple grid and 8 m wake.
const { floor, ceil, min, max, round } = Math
const ppm = 10, stride = 256, left = 17, south = 16
const columns = ceil((course.at(-1).x + 2 - left) * ppm)
let chart

function survey() {
  const first = new Int32Array(columns).fill(9999), end = new Int32Array(columns)
  for (const p of course) {
    const pad = p.width + .15
    const low = max(0, floor((p.x - left - pad) * ppm))
    const high = min(columns, ceil((p.x - left + pad) * ppm))
    for (let i = low; i < high; i++) {
      first[i] = min(first[i], 2 * floor((p.z - south - pad) * ppm / 2))
      end[i] = max(end[i], ceil((p.z - south + pad) * ppm))
    }
  }
  // Two adjacent RGBA8 texels per cell. Store column offsets in
  // four-texel blocks so even the broadest pools fit a 16-bit pointer.
  const align = n => 4 * ceil(n / 4)
  let count = align(columns)
  for (let i = 0; i < columns; i++) count += align(2 * max(0, end[i] - first[i]))
  const height = ceil(count / stride)
  if (height > 1024) throw Error('Upper wake chart exceeds 16-bit block offsets')
  const data = new Uint8Array(4 * stride * height)
  let offset = columns
  for (let i = 0; i < columns; i++) {
    const rows = end[i] - first[i]
    if (rows <= 0) continue
    if (first[i] < 0 || first[i] > 510 || rows > 255) throw Error('Upper wake column exceeds chart')
    offset = align(offset)
    const block = offset / 4
    data.set([first[i] / 2, rows, block % stride, floor(block / stride)], 4 * i)
    const x = left + (i + .5) / ppm
    for (let j = first[i]; j < end[i]; j++, offset += 2) {
      const z = south + (j + .5) / ppm, p = creekAt(x, z)
      if (!p || p.bank >= 0 || x <= 17.1) continue
      // Keep the local clearance and the full section depth separate.
      // The latter sets the speed for the whole contracting wet lane.
      const a = offset * 4
      data[a] = max(0, min(255, round(128 + 30 * p.vx)))
      data[a + 1] = max(0, min(255, round(128 + 30 * p.vz)))
      data[a + 2] = max(0, min(254, round(500 * (p.depth - creekGravel(x, z, p)))))
      data[a + 3] = round(128 + 1400 * p.lift)
      const depth = round(p.hydraulicDepth * 65535)
      data[a + 4] = depth % 256
      data[a + 5] = floor(depth / 256)
      const fall = stageDrop(p.level, .16)
      data[a + 6] = round(4000 * fall)
      // Exposed bark reflects a wake. A fully raised trunk lets it
      // through. Sample the 59 mm stage change in eight height bands.
      for (let b = 0; b < 8; b++) {
        const y = p.level - fall * b / 7 + p.lift * (1 - .6 * b / 7) ** 2
        if (touchesWood(x, y, z)) data[a + 7] |= 1 << b
      }
    }
  }
  // Reserve the last depth code for reflecting solids. Its hydraulic
  // footprint is the same one that splits the mean current and spray.
  for (const b of obstacles) {
    const x = (b.x - left) * ppm, z = (b.z - south) * ppm, r = b.r * ppm
    for (let i = floor(x - r); i <= floor(x + r); i++) {
      const start = 4 * (data[4 * i + 2] + stride * data[4 * i + 3])
      for (let j = first[i]; j < end[i]; j++) {
        if ((i + .5 - x) ** 2 + (j + .5 - z) ** 2 > r * r) continue
        const a = 4 * (start + 2 * (j - first[i])) + 2
        if (data[a]) data[a] = 255
      }
    }
  }
  return { data, height }
}

export function upperWakeChart() {
  chart ??= survey()
  const texture = new DataTexture(chart.data, stride, chart.height)
  texture.needsUpdate = true
  return texture
}

export const upperWakeGLSL = upperStageGLSL + `
uniform sampler2D upperWake;
bool inUpperReach(vec2 p){
 return p.x>17.1 && p.x<${(left + columns / ppm).toFixed(1)} && p.y>${south}. && p.y<64.;
}
vec3 upperWakeCell(vec2 p,float scale){
 ivec2 ij=ivec2(floor((p-vec2(${left}.,${south}.))*${ppm}.));
 ivec4 h=ivec4(texelFetch(upperWake,ivec2(ij.x%${stride},ij.x/${stride}),0)*255.+.5);
 int row=ij.y-2*h.x;
 if(row<0||row>=h.y)return vec3(0.);
 int k=4*(h.z+${stride}*h.w)+2*row;
 vec4 v=texelFetch(upperWake,ivec2(k%${stride},k/${stride}),0)*255.;
 if(v.b>254.5)return vec3(0.,0.,-1.);
 if(v.b<.5)return vec3(0.);
 vec4 q=texelFetch(upperWake,ivec2(k%${stride}+1,k/${stride}),0)*255.;
 float fraction=upperFraction(scale);
 int layer=clamp(int(7.*fraction+.5),0,7);
 if((int(q.a+.5)&(1<<layer))!=0)return vec3(0.,0.,-1.);
 float drop=q.b*fraction/4000.;
 float depth=v.b*.002+(v.a-128.)*(scale/1400.)-drop;
 if(depth<=0.)return vec3(0.);
 float speed=upperSpeed((q.r+256.*q.g)/65535.,drop,scale);
 return vec3((v.rg-128.)*(speed/30.),depth);
}
`
