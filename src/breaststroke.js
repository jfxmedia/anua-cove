// Phase zero is the end of the glide. One arm pull and one delayed
// whip kick, shared by the skeleton, propulsion and near-field water.
export const catchPhase = 0.2
export const kickPhase = 0.6

// Compact raised cosines keep each impulse smooth at both ends. Their
// integrals equal their half widths, so average drive stays at one.
function pulse(t, center, width) {
  const x = (t - center) / width
  return Math.abs(x) < 1 ? 0.5 + 0.5 * Math.cos(Math.PI * x) : 0
}
export const pullLoad = (t) => pulse(t, catchPhase + 0.07, 0.145)
export const kickLoad = (t) => pulse(t, kickPhase + 0.035, 0.135)
export const drive = (t) => 1 + 0.79 * (pullLoad(t) - 0.145) + 1.2 * (kickLoad(t) - 0.135)

// Nonuniform Hermite tracks. A reversal (folded heel, high elbow, etc.)
// has a zero tangent, so angles cannot overshoot their anatomical stops.
// First and last keys match with a quiet seam during the glide.
function track(keys) {
  const slopes = keys.map((row, i) =>
    row.map((v, j) => {
      if (!i || i === keys.length - 1) return 0
      const a = keys[i - 1],
        b = keys[i + 1]
      const l = (v - a[j]) / (row[0] - a[0])
      const r = (b[j] - v) / (b[0] - row[0])
      return l * r > 0 ? (2 * l * r) / (l + r) : 0
    }),
  )
  return (t, out) => {
    let i = 0
    while (i < keys.length - 2 && t > keys[i + 1][0]) i++
    const a = keys[i],
      b = keys[i + 1],
      dt = b[0] - a[0]
    const f = (t - a[0]) / dt,
      s = f * f * (3 - 2 * f)
    for (let j = 1; j < a.length; j++) {
      out[j - 1] =
        a[j] + (b[j] - a[j]) * s + dt * f * (1 - f) * ((1 - f) * slopes[i][j] - f * slopes[i + 1][j])
    }
    return out
  }
}

// One side in the swimmer's heading frame. X out, Y along the lane,
// Z toward the surface. Elbow and wrist directions are independent:
// wide high elbows stay up as the forearms pitch into the catch.
// phase | upper arm XYZ | forearm XYZ | shoulder reach | palm roll
// prettier-ignore
export const arms = track([
  [0,    -.14, 1, .02,   -.24, 1, .01,   1,    .08],
  [.08,   .16, 1, .03,    .24, 1,-.06,    .94, .22],
  [.16,   .62,.82,.01,    .62,.76,-.21,   .71, .3],
  [.22,   .92,.44,-.06,   .43,.36,-.87,   .37, .14],
  [.275,  .93,.04,-.32,  -.24,-.06,-.96,  .02,-.13],
  [.325,  .67,-.42,-.62, -.70,.41,-.59,   -.14,-.34],
  [.38,   .28,-.54,-.83, -.46,.87,-.13,  -.08,-.43],
  [.42,  -.08,-.32,-.95, -.235,.93,.16,     .13,-.49],
  [.475, -.19,.44,-.88,  -.192,.95,.12,    .5, -.4],
  [.545, -.12,.93,-.39,  -.235,.96,-.13,   .9, -.12],
  [.62,  -.13,1,-.14,    -.27,1,-.12,    1,    .01],
  [.77,  -.14,1,-.02,    -.24,1,-.06,    1,    .08],
  [1,    -.14,1,.02,     -.24,1,.01,     1,    .08],
])

// phase | pitch from hips | spine extension | gaze lift | hip sink (m)
// Surface breaststroke keeps the chin clear throughout the glide.
// prettier-ignore
export const axis = track([
  [0,    .015, .305, .01,  .157],
  [.14,  .025, .325, .04,  .159],
  [.26,  .065, .435, .08,  .163],
  [.35,  .118, .56,  .1,   .172],
  [.415, .125, .49,  .056, .19],
  [.52,  .074, .35,  .0,   .197],
  [.635, .016, .316,-.035, .177],
  [.735,-.008, .31, -.026, .148],
  [.86,  .005, .305, .0,   .153],
  [1,    .015, .305, .01,  .157],
])

// phase | hip flex | thigh spread | twist | knee flex | ankle | turnout
// Keep the knees narrower than the feet during propulsion. The sole
// presents backwards briefly before the pointed insteps snap together.
// prettier-ignore
export const legs = track([
  [0,   -.055,-.14, 0,    .075,-1.14, .04],
  [.24, -.065,-.14,  0,    .09, -1.14, .04],
  [.34, -.04, -.115,-.03,  .25, -1,    .06],
  [.42,  .24, -.03, -.08, 1.02, -.79,  .12],
  [.51,  .78,  .14, -.2,  2.08, -.38,  .33],
  [.555, .94,  .23, -.13, 2.32,  .02,  .85],
  [.602, .78,  .28,  .22, 2.05,  .12, 1.12],
  [.66,  .34,  .225, .36, 1.02, -.09,  .85],
  [.725, .045, .07,  .13,  .22, -.64,  .42],
  [.805,-.06, -.14, .01,  .07,-1.11, .08],
  [.895,-.07, -.142, 0,    .06,-1.15, .04],
  [1,   -.055,-.14, 0,    .075,-1.14, .04],
])
