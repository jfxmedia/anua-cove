import { weights } from './reconstruction-weights.js'

// Fit to four contrast knots at half scale and four at native scale.
// One shared weight keeps RGB aligned and preserves the local color hull.
// Form both candidates in the same encoding as the history clamp.
const row = offset => weights.slice(offset, offset + 4).map(x => x.toFixed(6)).join(',')
export const reconstructionFilterWGSL = `
fn reconstructionFilter(c00: vec3f, c10: vec3f, c01: vec3f, c11: vec3f, frac: vec2f, scale: f32) -> vec3f {
  let range = max(max(c00,c10),max(c01,c11)) - min(min(c00,c10),min(c01,c11));
  let x = min(3.,6.*max(range.r,max(range.g,range.b)));
  let i = min(2u,u32(x));
  let row = mix(vec4f(${row(0)}),vec4f(${row(4)}),clamp(scale*2.-1.,0.,1.));
  let gain = mix(row[i],row[i+1u],x-f32(i));
  let t = frac*frac*(3.-2.*frac);
  let bilinear = mix(mix(c00,c10,frac.x),mix(c01,c11,frac.x),frac.y);
  let smoothed = mix(mix(c00,c10,t.x),mix(c01,c11,t.x),t.y);
  return mix(bilinear,smoothed,gain);
}
`
