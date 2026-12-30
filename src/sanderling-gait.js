import { smooth } from './coast.js'

// A stride contains two footfalls. At 0.245 m/s this gives the 262
// steps/min seen in feeding birds on sand (Estuaries and Coasts, 2016,
// table 6). Lengthening the stride in a sprint is an animation estimate.
export function strideLength(speed) {
  return 0.112 + 0.152 * smooth(0.32, 2.35, speed)
}
