import { blocks } from '../src/falls-rock.js'
import { falls } from '../src/jungle-creek.js'

// The same sampled sections as ledgeHeight, in the jet's local coordinates.
// Keep this immutable table beyond both active scratch arrays. The four
// pressure storage bindings suffice even on the smaller WebGPU layout.
export function springSections() {
  const data = new Float32Array(4 * (blocks.length + blocks.reduce((n, b) => n + 2 * b.sections.length, 0)))
  let first = blocks.length
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i]
    data.set([b.center - falls.z, b.width, b.count, first], 4 * i)
    for (const s of b.sections) {
      data.set([s.x - falls.x, s.back - falls.x, s.y, s.grade, s.phase, 0, 0, 0], 4 * first)
      first += 2
    }
  }
  return data
}

const upper = blocks.filter(b => b.stage === 0).length
export const rockProjection = `
fn crown(x: f32, z: f32, start: u32, end: u32) -> f32 {
  let base = 2u * arrayLength(&result);
  var front = 1000.0;
  var lip = 0.5;
  var height = -1000.0;
  for (var j = start; j < end; j++) {
    let b = scratch[base + j];
    let lateral = z - b.x;
    if (abs(lateral) > b.y) { continue; }
    let t = clamp(0.5 + lateral * 0.5 / b.y, 0.0, 1.0) * b.z;
    let i = min(u32(t), u32(b.z) - 1u);
    let f = t - f32(i);
    let k = base + u32(b.w) + 2u * i;
    let p = mix(scratch[k], scratch[k+2u], f);
    if (p.x < front) {
      front = p.x;
      lip = p.z;
    }
    if (x >= p.x - 0.000001 && x <= p.y) {
      let phase = mix(scratch[k+1u].x, scratch[k+3u].x, f);
      let run = max(0.0, x - p.x);
      let joint = 0.014 * (cos(phase + 17.0 * run) - cos(phase));
      height = max(height, p.z + p.w * run + 0.028 * run / (0.033 + run) + joint);
    }
  }
  return select(lip, height, height > -1000.0);
}

// Resolve sustained crown contact after both pressure iterations. The
// position is the gravity prediction, so recover the start of this step
// before taking the gradient. New impacts still use the swept CPU path.
fn slide(p: Parcel, correction: vec3f) -> vec3f {
  let lower = p.velocity.w == 2.0;
  let start = select(0u, ${upper}u, lower);
  let end = select(${upper}u, ${blocks.length}u, lower);
  let q = p.posVolume.xz - p.velocity.xz / 60.0;
  let dx = crown(q.x + 0.024, q.y, start, end) - crown(q.x - 0.024, q.y, start, end);
  let dz = crown(q.x, q.y + 0.024, start, end) - crown(q.x, q.y - 0.024, start, end);
  let g = clamp(vec2f(dx, dz) / 0.048, vec2f(-0.85), vec2f(0.85));
  let v = p.velocity.xyz + correction;
  let impulse = max(0.0, dot(g, v.xz) - v.y) / (1.0 + dot(g, g));
  let tangent = v - vec3f(g.x, -1.0, g.y) * impulse;
  return 0.977 * vec3f(tangent.xy, tangent.z / (1.05 + 0.16 * impulse)) - p.velocity.xyz;
}
`
