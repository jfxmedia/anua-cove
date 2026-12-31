// Private replay only. Match train-history.mjs without reading targets,
// installing game bindings or interpolating checkpoint text into WGSL.
import { historySignature } from './history-shader.mjs'

const width = 11, hidden = 8, head = width * hidden

export function neuralShader(model) {
  if (model?.version !== 'cove-history-v1' || !Array.isArray(model.weights) ||
      model.weights.length !== head + hidden + 1) throw Error('Invalid history model')
  if (model.signature !== historySignature()) throw Error('Incompatible replay signature')
  // Nine significant digits round-trip f32. Bound the coefficients before
  // emission so even saturated units have finite intermediate sums.
  const weights = Array.from(model.weights, value => {
    if (!Number.isFinite(value) || Math.abs(value) > 64) throw Error('Invalid history weight')
    return Math.fround(value).toExponential(8) + 'f'
  })
  // Transpose four neurons at a time, keeping the trainer's feature order.
  const pack = (first, stride) =>
    'vec4f(' + Array.from({ length: 4 }, (_, lane) => weights[first + lane * stride]).join(',') + ')'
  const features = [
    'w', 'min(1.,change*8.)', 'min(1.,travel/16.)', 'min(1.,contrast*4.)',
    'scale', 'coverage', 'select(0.,1.,tag==5u)', 'surfaceCode', 'mean', 'delta',
  ]
  function layer(first) {
    const column = j => pack(first * width + j, width)
    return [...features.map((x, j) => column(j) + '*' + x), column(width - 1)].join('+\n    ')
  }
  return `
fn neuralWeight(w:f32, change:f32, travel:f32, contrast:f32, scale:f32, coverage:f32,
                tag:u32, c:vec3f, limited:vec3f)->f32 {
  if(w<=0. || coverage<=0. || tag==0u || tag==4u || tag>8u){return 0.;}
  let water=select(0.,1.,tag==6u);
  let surfaceCode=select(select(water,-1.,tag==7u),.5,tag==8u);
  let mean=(c.r+c.g+c.b)/3.;
  let delta=(limited.r+limited.g+limited.b-c.r-c.g-c.b)/3.;
  let a=${layer(0)};
  let b=${layer(4)};
  // tanh(10) already rounds to one at f32 precision.
  let h0=tanh(clamp(a,vec4f(-10.),vec4f(10.)));
  let h1=tanh(clamp(b,vec4f(-10.),vec4f(10.)));
  let score=${weights[head + hidden]}+dot(h0,${pack(head, 1)})+dot(h1,${pack(head + 4, 1)});
  let offset=clamp(tanh(clamp(score,-10.,10.)),-1.,1.);
  // At offset=-1 the analytical floor is w squared. Avoid cancellation
  // turning a tiny positive weight into a rejected history sample.
  return clamp(w+w*(1.-w)*offset,w*w,1.);
}
`
}
