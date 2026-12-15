// Phase zero is the end of the glide. One arm pull and one delayed
// whip kick, shared by the skeleton, propulsion and near-field water.
export const catchPhase = 0.2
export const kickPhase = 0.65

// Compact raised cosines keep each impulse smooth at both ends. Their
// integrals equal their half widths, so average drive stays at one.
function pulse(t, center, width) {
  const x = (t - center) / width
  return Math.abs(x) < 1 ? 0.5 + 0.5 * Math.cos(Math.PI * x) : 0
}
export const pullLoad = (t) => pulse(t, catchPhase + 0.07, 0.145)
export const kickLoad = (t) => pulse(t, kickPhase + 0.035, 0.121)
export const drive = (t) => 1 + 0.79 * (pullLoad(t) - 0.145) + 1.2 * (kickLoad(t) - 0.121)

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
  [.37,   .285,-.49,-.83, -.445,.86,-.16, -.055,-.435],
  [.412, -.001,-.266,-.96,-.294,.924,.12,  .11, -.48],
  [.46,  -.15, .18,-.975,-.212,.97,.15,    .4,  -.425],
  [.51,  -.168,.667,-.741,-.194,.975,.04,  .685,-.27],
  [.568, -.124,.917,-.398,-.238,.96,-.08,  .87, -.105],
  [.64,  -.12,1,-.18,    -.258,1,-.11,    .94,   .01],
  [.768, -.145,1,-.033,  -.255,1,-.09,   1.04,   .058],
  [.902, -.15,1, .008,   -.235,1,-.017,  1.06,   .069],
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

// phase | thigh pitch | knee half-width (m) | shin pitch | ankle
// half-width (m) | plantar flexion | turnout. Angles are radians in
// the pelvis frame, widths are measured from the swimmer's midline.
// Draw the knees under the hips, hold heels INSIDE the knees until
// loaded, then pull the knees in as the shins sweep out and back.
// prettier-ignore
export const legs = track([
  [0,     .015, .090, -.035, .065, -1.135, .085],
  [.185,  .01,  .090, -.05,  .065, -1.135, .085],
  [.265,  .064, .099, -.068, .07,  -1.11,  .09],
  [.335,  .255, .146, -.237, .079, -1.04,  .106],
  [.405,  .632, .203, -.708, .095, -.84,   .152],
  [.47,   .923, .243,-1.238, .099, -.542,  .233],
  [.525,  1.048, .256,-1.486, .109, -.204,  .373],
  [.563,  1.027, .248,-1.496, .142, -.085,  .558],
  [.60,   .894, .222,-1.391,  .225, -.012,  .716],
  [.65,   .608, .194,-1.021, .372, -.06,   .785],
  [.692,  .317, .174,-.627,  .408, -.24,   .725],
  [.745,  .105, .147,-.255,  .306, -.561,  .522],
  [.803,  .025, .108,-.096,  .161, -.929,  .258],
  [.868,  .0,   .088,-.058,  .061,-1.125,  .085],
  [.93,   .005, .088,-.044,  .063,-1.143,  .079],
  [1,     .015, .090,-.035,  .065,-1.135,  .085],
])
