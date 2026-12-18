// CMU 35_01 and 09_01. Phase zero is the right foot ahead of the left.
// Blend at equal stride phase so changing speed does not restart either take.
import cycles from './capture.json' with {type: 'json'}

export function capture(key, cycle, run) {
  const t = (cycle - Math.floor(cycle)) * 48
  const i = Math.floor(t), j = (i + 1) % 48, f = t - i
  const a = cycles[0][key], b = cycles[1][key]
  const walk = a[i] + f * (a[j] - a[i])
  return walk + run * (b[i] + f * (b[j] - b[i]) - walk)
}
