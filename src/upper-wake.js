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
  let count = columns
  for (let i = 0; i < columns; i++) count += max(0, end[i] - first[i])
  const height = ceil(count / stride)
  if (height > 256) throw Error('Upper wake chart exceeds 16-bit offsets')
  const data = new Uint8Array(4 * stride * height)
  let offset = columns
  for (let i = 0; i < columns; i++) {
    const rows = end[i] - first[i]
    if (rows <= 0) continue
    if (first[i] < 0 || first[i] > 510 || rows > 255) throw Error('Upper wake column exceeds chart')
    data.set([first[i] / 2, rows, offset % stride, floor(offset / stride)], 4 * i)
    const x = left + (i + .5) / ppm
    for (let j = first[i]; j < end[i]; j++, offset++) {
      const z = south + (j + .5) / ppm, p = creekAt(x, z)
      if (!p || p.bank >= 0 || x <= 17.1) continue
      // Full-flow velocity and head share the rain multiplier at each
      // pressure tick. A zero depth stops a pulse at a dry gravel bank.
      const a = offset * 4
      data[a] = max(0, min(255, round(128 + 30 * p.vx)))
      data[a + 1] = max(0, min(255, round(128 + 30 * p.vz)))
      data[a + 2] = max(0, min(254, round(500 * (p.depth - creekGravel(x, z, p)))))
      data[a + 3] = round(128 + 1400 * p.lift)
      // Ripples encounter only the bark crossing the waterline.
      if (data[a + 2] && touchesWood(x, p.level, z)) data[a + 2] = 255
    }
  }
  // Reserve the last depth code for reflecting solids. Its hydraulic
  // footprint is the same one that splits the mean current and spray.
  for (const b of obstacles) {
    const x = (b.x - left) * ppm, z = (b.z - south) * ppm, r = b.r * ppm
    for (let i = floor(x - r); i <= floor(x + r); i++) {
      const start = data[4 * i + 2] + stride * data[4 * i + 3]
      for (let j = first[i]; j < end[i]; j++) {
        if ((i + .5 - x) ** 2 + (j + .5 - z) ** 2 > r * r) continue
        const a = 4 * (start + j - first[i]) + 2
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

export const upperWakeGLSL = `
uniform sampler2D upperWake;
bool inUpperReach(vec2 p){
 return p.x>17.1 && p.x<${(left + columns / ppm).toFixed(1)} && p.y>${south}. && p.y<64.;
}
vec3 upperWakeCell(vec2 p,float scale){
 ivec2 ij=ivec2(floor((p-vec2(${left}.,${south}.))*${ppm}.));
 ivec4 h=ivec4(texelFetch(upperWake,ivec2(ij.x%${stride},ij.x/${stride}),0)*255.+.5);
 int row=ij.y-2*h.x;
 if(row<0||row>=h.y)return vec3(0.);
 int k=h.z+${stride}*h.w+row;
 vec4 v=texelFetch(upperWake,ivec2(k%${stride},k/${stride}),0)*255.;
 if(v.b>254.5)return vec3(0.,0.,-1.);
 if(v.b<.5)return vec3(0.);
 float depth=v.b*.002+(v.a-128.)*(scale/1400.);
 return vec3((v.rg-128.)*(scale/30.),max(0.,depth));
}
`
