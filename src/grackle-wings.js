import { clamp, smooth } from './coast.js'
import { beat, bath } from './grackle-beat.js'

// Symmetric Blender actions. The controller owns the clock. Both start
// high at the shoulder, with the hand reversing a little later.
function strokeAt(track, cycle) {
  const frame = (cycle - Math.floor(cycle)) * track.length
  const i = Math.floor(frame)
  const a = track[i],
    b = track[(i + 1) % track.length]
  return (k) => (a[k] + (b[k] - a[k]) * (frame - i)) * 0.001
}

export function poseWings(wings, pose) {
  const { phase, spread, tuck, brake, bank, bound = 0, balancing = 0, flutter = 0 } = pose
  const sample = strokeAt(beat, phase / (2 * Math.PI))
  const bathStroke = flutter ? strokeAt(bath, pose.bathPhase) : null
  // Open from the flank before extending the wrist. A short closed-wing
  // bound interrupts the stroke without stopping its phase clock.
  const open = spread * (1 - bound)
  // Lift the upper arm before reaching out past the inclined rib. Keep
  // these short balancing strokes above the plane of the feet.
  const roll = (1 - balancing) * smooth(0, 0.78, open) + balancing * clamp(1.18 * open)
  const arm = smooth(0.07 + 0.21 * balancing, 0.95, open)
  const hand = smooth(0.2 + 0.22 * balancing, 1, open)
  const turn = clamp(bank, -0.6, 0.6) * open
  const drive = 0.46 + 0.54 * tuck
  const lift = 0.49 * (1 - tuck) + 0.11 * brake + 0.23 * balancing
  const stroke = sample(2)
  for (const { s, shoulder, elbow, wrist, fanFeathers } of wings) {
    fanFeathers?.(open + (0.55 - open) * flutter)
    // At low clearance the bottom of the stroke rises. The outside wing
    // carries farther in a turn. On approach both wrists swing forward.
    const height = lift + drive * stroke + s * turn * (0.1 + 0.12 * stroke)
    shoulder.rotation.set(
      arm * (sample(0) - 0.21 * brake),
      s * (1.25 + arm * (sample(1) - 0.12 * brake - 1.25)),
      s * (-1.57 + roll * (height + 1.57)),
      'ZYX',
    )
    elbow.rotation.set(
      arm * sample(3),
      s * (-0.97 + arm * (sample(4) + 0.97)),
      s * arm * drive * sample(5),
      'ZYX',
    )
    wrist.rotation.set(
      hand * (sample(6) - 0.15 * brake),
      s * (0.92 + hand * (sample(7) - 0.1 * brake - 0.92)) - 0.16 * turn * hand,
      s * hand * drive * sample(8),
      'ZYX',
    )
    if (bathStroke) {
      // Keep the hand cupped through the splash. An interrupted bath
      // blends directly into the initial opening of the escape stroke.
      function cup(joint, k) {
        const r = joint.rotation
        r.set(
          r.x + (bathStroke(k) - r.x) * flutter,
          r.y + (s * bathStroke(k + 1) - r.y) * flutter,
          r.z + (s * bathStroke(k + 2) - r.z) * flutter,
          'ZYX',
        )
      }
      cup(shoulder, 0)
      cup(elbow, 3)
      cup(wrist, 6)
    }
  }
}
