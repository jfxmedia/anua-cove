import { spatialWeights } from './spatial-weights.js'

// Each lane is one tap. The four taps share a tiny network and compete
// for one normalized RGB kernel. Rotating or mirroring a footprint merely
// permutes the lanes. A positive prior keeps flat regions flat and bounds
// the result to the input colors, including at disocclusions and cuts.
const inputs = ['1.', 'detail', 'base', 'mean', 'delta', 'abs(delta)', 'diagonal', 'edge']
// A tap has at most one material feature. Select its learned coefficient
// directly instead of multiplying four one-hot vectors per hidden unit.
// The order follows tools/train-spatial.py, including the zero default.
const materials = ['leaf', 'water', 'foam', 'reactive']
const hidden = spatialWeights[0].map((_, j) => {
  const weight = i => spatialWeights[i][j].toFixed(7)
  const dot = inputs.map((x, i) => x + '*' + weight(i)).join('+')
  const bias = materials.reduce((sum, mask, i) =>
    'select(' + sum + ',vec4f(' + weight(inputs.length + i) + '),' + mask + ')', 'vec4f(0.)')
  return 'max(vec4f(0.),' + dot + '+' + bias + ')*' + weight(inputs.length + materials.length)
})
export const spatialWGSL = `
fn neuralSpatial(c00:vec3f,c10:vec3f,c01:vec3f,c11:vec3f,frac:vec2f,scale:f32,ids:vec4u)->vec3f {
  let dx=vec4f(frac.x,1.-frac.x,frac.x,1.-frac.x);
  let dy=vec4f(frac.y,frac.y,1.-frac.y,1.-frac.y);
  let base=(1.-dx)*(1.-dy);
  let detail=clamp((scale-.5)*4.,0.,1.);
  let luma=vec3f(.25,.5,.25);
  let y=vec4f(dot(c00,luma),dot(c10,luma),dot(c01,luma),dot(c11,luma));
  let mean=dot(y,vec4f(.25));
  let delta=y-mean;
  let diagonal=abs(y-y.wzyx);
  let edge=dx*abs(y-y.yxwz)+dy*abs(y-y.zwxy);
  let leaf=ids==vec4u(5u);
  let water=ids==vec4u(6u);
  let foam=ids==vec4u(8u);
  let reactive=ids==vec4u(4u);
  let logits=${hidden.join('+\n             ')};
  let k=(base+.012)*exp2(clamp(logits,vec4f(-3.),vec4f(3.)));
  return (c00*k.x+c10*k.y+c01*k.z+c11*k.w)/dot(k,vec4f(1.));
}
`
