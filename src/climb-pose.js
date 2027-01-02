import * as T from 'three'
import { bend } from './climb-motion.js'
import { clamp, smooth } from './coast.js'

// Solve in the character's frame. All targets are locked in the approach
// frame, so looking around cannot drag a loaded hand along the cliff.
export function climber(joints, limbs) {
  const { Hips, Spine, Chest, Neck, Head } = joints
  const V = T.Vector3,
    Q = T.Quaternion
  const delta = new V(),
    pole = new V(),
    upper = new V(),
    lower = new V()
  const goal = new V(),
    origin = new V(),
    direction = new V()
  const parent = new Q(),
    end = new Q(),
    target = new Q(),
    aQ = new Q(),
    bQ = new Q()
  const angles = new T.Euler()
  const frame = new T.Matrix4(),
    x = new V(),
    z = new V()
  function orient(q, axis, guide) {
    x.crossVectors(axis, guide).normalize()
    z.crossVectors(x, axis)
    return q.setFromRotationMatrix(frame.makeBasis(x, axis, z))
  }
  const bind = limbs.map((l) => {
    const arm = l.elbow.position.clone().normalize(),
      forearm = l.hand.position.clone().normalize(),
      fingers = l.fingers.position.clone().normalize()
    return {
      arm,
      forearm,
      axis: orient(new Q(), arm, forearm).invert(),
      kneeAxis: new V().crossVectors(l.upper, l.lower).normalize(),
      a: l.elbow.position.length(),
      b: l.hand.position.length(),
      fingers,
      palm: orient(new Q(), fingers, joints[l.sign < 0 ? 'Thumb1L' : 'Thumb1R'].position).invert(),
    }
  })
  function angle(b, rx, ry, rz, w) {
    b.quaternion.slerp(target.setFromEuler(angles.set(rx, ry, rz)), w)
  }
  // A projecting shoulder can catch the knee while both hands and
  // the shoe are loaded. Compare two bends on the same IK circle, in
  // the frame of the scanned wall. Turning around the thigh-to-ankle
  // axis leaves both the ankle and the length of the chain unchanged.
  const relief = new Float64Array(2)
  const wallToActor = new Q(), actorToWall = new Q()
  const wallPoint = new V()
  function kneeGap(r, v, along, across) {
    const y = r.body[1] - 0.92 + origin.y + delta.y * along + v.y * across
    if (y >= r.rise + 0.11) return Infinity
    wallPoint.copy(origin).addScaledVector(delta, along).addScaledVector(v, across).applyQuaternion(actorToWall)
    const x = r.body[2] + wallPoint.x
    const d = r.body[0] - wallPoint.z
    return r.face(y, x) - d
  }

  function guideKnee(r, side, along, across) {
    // Hand back to the authored bend as the trailing foot comes over.
    const ease = r.kind === 'step' ? 1 : smooth(0.91, 0.63, r.poseTime - r.press)
    if (!ease) return
    const i = side < 0 ? 0 : 1
    // Reserve 5 cm on this side of the midline for each knee.
    const lateral = side * (origin.x + delta.x * along + pole.x * across)
    const turn = -side * clamp((lateral - 0.05) / across, 0, 0.41)
    let amount = 0
    const space = kneeGap(r, pole, along, across)
    if (space < 0.14 && turn) {
      direction.copy(pole).applyAxisAngle(delta, turn)
      const gain = kneeGap(r, direction, along, across) - space
      amount = smooth(0.003, 0.035, gain) * smooth(0.14, 0.04, space)
    }
    // The lead knee swings past the lip in one short arc. Filter
    // single-frame projections more heavily there than on the brace.
    const lead = side === r.side
    const rate = lead ? 12 : 24
    const response = amount > relief[i] ? rate : rate * 0.7
    relief[i] += (amount - relief[i]) * (1 - Math.exp(-elapsed * response))
    pole.applyAxisAngle(delta, turn * relief[i] * ease)
  }

  // Independent shortest rotations can make a tucked knee bend sideways
  // under the skin. Roll each bone about its own solved direction toward
  // the common bend axis. The ankle and shoe keep their world targets.
  const bendAxis = new V()
  function alignKnee(rest, axis, rotation, amount) {
    direction.copy(rest).applyQuaternion(rotation)
    // The signed sine softens large corrections and is continuous at ±π.
    const error = x.crossVectors(direction, bendAxis).dot(axis)
    rotation.premultiply(target.setFromAxisAngle(axis, error * amount))
  }

  // The elbow and knee describe a circle perpendicular to the contact
  // direction. Pick the point closest to the bend hint. Never stretch bone
  // lengths or drive a hinge straight through its singularity.
  function chain(root, hinge, tip, u, v, a, b, weight, hint, armBasis, sweep = false, landing) {
    // Blending rotations cuts a chord below the stone as the knee
    // straightens. Blend the sole target first and solve the whole leg.
    const release = landing ? 1 - weight : 0
    if (landing) {
      goal.lerp(landing.ankle, release)
      end.slerp(target.setFromEuler(landing.angles), release)
      weight = 1
    }
    delta.subVectors(goal, origin)
    // Match the walking solver's extension reserve on the last frame.
    const limit = a + b - (0.002 - 0.0015 * release)
    let length = clamp(delta.length(), Math.abs(a - b) + 0.065, limit)
    // Ease into the last few centimetres of leg extension. Otherwise a
    // small change of reach produces a large knee rotation at lockout.
    if (!armBasis) {
      const slack = limit - delta.length()
      const band = 0.043 * (1 - release)
      if (Math.abs(slack) < band) length = limit - (slack + band) ** 2 / (4 * band)
    }
    delta.normalize()
    const along = (length * length + a * a - b * b) / (2 * length)
    // Form a forward hinge in the leg's sagittal plane. Unlike a fixed
    // world-space pole this continues to lift the knee as the heel passes
    // underneath the hip. The X component carries the sampled turnout.
    if (!armBasis && !sweep) {
      const norm = Math.max(0.001, Math.hypot(delta.y, delta.z))
      pole.set(pole.x, -delta.z / norm, delta.y / norm)
      if (landing) pole.lerp(direction.set(landing.sign * 0.057, 0, -1), release)
    }
    pole.addScaledVector(delta, -pole.dot(delta)).normalize()
    const across = Math.sqrt(Math.max(0, a * a - along * along))
    const rockLeg = !armBasis && !sweep && active.walkBlend && !active.stem && !active.cascade
    if (rockLeg && across > 0 && weight > 0.01)
      guideKnee(active, root.position.x < 0 ? -1 : 1, along, across)
    if (elapsed < 0.1) limitBend(hint)
    hint.copy(pole)
    upper.copy(delta).multiplyScalar(along).addScaledVector(pole, across).normalize()
    lower
      .copy(delta)
      .multiplyScalar(length - along)
      .addScaledVector(pole, -across)
      .normalize()
    if (armBasis) {
      orient(aQ, upper, lower).multiply(armBasis)
      direction.copy(v).applyQuaternion(aQ)
      bQ.setFromUnitVectors(direction, lower).multiply(aQ)
    } else {
      aQ.setFromUnitVectors(u, upper)
      bQ.setFromUnitVectors(v, lower)
      if (rockLeg) {
        const rest = bind[root.position.x < 0 ? 0 : 1].kneeAxis
        // Leave some twist in a deep fold and fade with sin²(flexion)
        // near extension, where the bend plane becomes ill-defined.
        bendAxis.crossVectors(upper, lower)
        const flex = upper.dot(lower) > 0 ? bendAxis.lengthSq() : 1
        const brace = smooth(active.walkBlend, 2 * active.walkBlend, active.time)
        const amount = 0.82 * flex * brace * (1 - release)
        bendAxis.normalize()
        alignKnee(rest, upper, aQ, amount)
        alignKnee(rest, lower, bQ, amount)
      }
    }
    root.quaternion.slerp(target.copy(parent).invert().multiply(aQ), weight)
    hinge.quaternion.slerp(target.copy(aQ).invert().multiply(bQ), weight)
    tip.quaternion.slerp(target.copy(bQ).invert().multiply(end), weight)
  }

  // The bend normal becomes ill-defined when a target passes close to
  // the shoulder. Bound its rotation in the bend plane, preserving reach.
  const hints = Array.from({ length: 4 }, () => new V())
  const wrists = [new Q(), new Q()]
  let clock, active, elapsed
  const prior = new V()
  function limitBend(hint) {
    prior.copy(hint).addScaledVector(delta, -hint.dot(delta)).normalize()
    const turn = Math.atan2(direction.crossVectors(prior, pole).dot(delta), prior.dot(pole))
    const speed = 11 * elapsed
    if (Math.abs(turn) > speed) pole.copy(prior).applyAxisAngle(delta, clamp(turn, -speed, speed))
  }
  function shoulder(arm, clavicle) {
    origin.copy(arm.position)
    parent.identity()
    for (let b = clavicle; b !== Hips.parent; b = b.parent) {
      origin.applyQuaternion(b.quaternion).add(b.position)
      parent.premultiply(b.quaternion)
    }
  }
  const up = new V(0, 1, 0)
  // Solve in the local tangent frame, then incline the whole articulated
  // body around the pelvis. This keeps the knees outside a leaning stem.
  function hug(r) {
    const w = smooth(0, 0.17, r.time)
    Hips.position.lerp(goal.set(0, 0.92, 0), w)
    angle(Hips, -r.lean * 0.48, r.twist, -r.bank, w)
    angle(Spine, -r.lean * 0.32, -r.twist * 0.91, r.bank * 0.64, w)
    angle(Chest, -r.lean * 0.2, -r.twist, r.bank * 0.88, w)
    angle(Neck, r.lean * 0.53 + r.look * 0.4, 0.066, 0, w)
    angle(Head, r.lean * 0.47 + r.look * 0.6, 0.105 + r.twist, 0, w)
    for (let i = 0; i < 2; i++) {
      const l = limbs[i], s = l.sign, rest = bind[i]
      const grip = r.limbs[i], foot = r.limbs[i + 2]
      goal.copy(foot.target).add(Hips.position)
      origin.copy(l.thigh.position).applyQuaternion(Hips.quaternion).add(Hips.position)
      parent.copy(Hips.quaternion)
      pole.x = s * (0.14 + 1.69 * foot.pin + 0.48 * foot.open)
      // Turn the instep in and point the toes down as the feet let go.
      end.setFromEuler(angles.set(
        (0.18 - 0.46 * foot.open) * foot.pin,
        -s * (0.07 + (0.19 + 2 * (0.95 - foot.angle)) * foot.pin) + foot.turn * foot.pin,
        -s * (0.64 - 0.34 * foot.open) * foot.pin,
      ))
      chain(l.thigh, l.knee, l.foot, l.upper, l.lower, l.a, l.b, foot.weight, hints[i])
      l.toe.rotation.x *= 1 - foot.weight
      goal.copy(grip.target).add(Hips.position)
      const hang = r.hang?.weight ?? 0
      angle(l.clavicle, 0, s * 0.18, s * (0.091 + 0.135 * grip.open + 0.27 * hang), grip.weight)
      shoulder(l.arm, l.clavicle)
      pole.set(s * (1 + grip.open * 0.45), -0.72 + grip.open * 0.48, 0.52)
      const a = grip.angle + 0.18 + s * grip.turn
      direction.set(s * Math.cos(a), 0.14 + grip.open * 0.21, -Math.sin(a)).normalize()
      orient(end, direction, up).multiply(rest.palm)
      chain(l.arm, l.elbow, l.hand, rest.arm, rest.forearm, rest.a, rest.b,
        grip.weight, hints[i + 2], rest.axis)
      l.poseHand(0.36 - 0.26 * grip.open, grip.weight)
    }
    Hips.quaternion.premultiply(r.tilt)
  }
  // A speed vault banks over the supporting hand. The outside knee
  // drives first, the inside foot comes through last to land on stride.
  const yaw = new Q(), guide = new V()
  function vault(r, heading) {
    const { flight: f, side, contact, time, landingTime, duration } = r
    const gather = smooth(0, r.takeoff, time)
    const settle = smooth(landingTime, duration, time)
    const w = 1 - settle
    const roll = smooth(-0.055, 0.39, f) * (1 - smooth(0.57, 0.94, f))
    const brace = r.over ? (r.plant == null ? 0 : 1) : 1
    const bank = side * roll * brace
    const lean = r.over ? 0.09 + 0.21 * r.effort * roll : 0.24 + 0.16 * gather - 0.23 * roll
    const twist = side * (0.24 * roll - 0.12 * smooth(0.55, 0.95, f))
    Hips.position.lerp(goal.set(0, 0.92, 0), w)
    angle(Hips, -lean * 0.47, twist, 0.84 * bank, w)
    angle(Spine, -lean * 0.31, -0.64 * twist, 0.19 * bank, w)
    angle(Chest, -lean * 0.22, -0.63 * twist, 0.11 * bank, w)
    angle(Neck, 0.38 * lean, 0.12 * bank, -0.31 * bank, w)
    angle(Head, 0.46 * lean, -0.09 * bank, -0.36 * bank, w)
    yaw.setFromAxisAngle(up, -heading)
    for (let i = 0; i < 2; i++) {
      const l = limbs[i], s = l.sign, rest = bind[i]
      const outside = side === s
      const sweep = outside
        ? smooth(-0.13, 0.31, f) * (1 - smooth(0.65, 1, f))
        : smooth(-0.09, 0.29, f) * (1 - smooth(0.67, 1, f))
      // The two heels pass at different heights and fore/aft offsets.
      // Turn the shins with the pelvis and reach back under the hips
      // before unlocking the planted foot into the normal gait solver.
      const through = smooth(0.51, 0.97, f)
      // On a downhill exit the root descends while the inside heel is
      // still above the far edge. Hold it up through the tuck; release
      // the extra clearance with the sweep, not at the contact instant.
      const heel = 0.04 + Math.max(0, r.drop * (0.5 - f))
      const height = outside ? 0.19 + 0.28 * through : 0.078 + heel * sweep
      const along = outside
        ? 0.22 - 0.48 * smooth(0.11, 0.5, f) + 0.64 * smooth(0.63, 1, f)
        : 0.25 - 0.52 * through
      const recovery = Math.max(0, time - landingTime)
      goal.set(s * 0.064 + side * (outside ? 0.646 : 0.56) * sweep,
        height + (outside ? 0.84 : 0.77) * sweep,
        along + (outside ? -0.04 : 0.035) * sweep + (outside ? 0 : recovery * r.speed))
      if (r.over) {
        // Carry the lead foot over first. Hold the trailing heel above
        // the measured back edge until the toe is clear, even downhill.
        const d = time * r.speed
        const advance = outside ? -0.24 + 0.46 * smooth(r.back - 0.16, r.end, d)
          : 0.24 - 0.51 * smooth(0.16, r.front + 0.24, d)
        const cross = d - advance
        const up = smooth(0, Math.max(0.04, r.front - 0.23), cross + (outside ? 0.1 : 0.15))
        const down = smooth(r.back + 0.09, r.back + 0.36, cross)
        const raised = up * (1 - down)
        const clearance = r.rise + 0.1 + (outside ? 0.025 : 0.065)
        goal.set(s * 0.09 + side * 0.23 * brace * raised,
          0.08 + clearance * raised + r.drop * down - (r.body[1] - 0.92),
          advance)
      }
      origin.copy(l.thigh.position).applyQuaternion(Hips.quaternion).add(Hips.position)
      parent.copy(Hips.quaternion)
      pole.set(s * 0.12 + side * 0.62 * sweep, 0.12 + (outside ? 0.32 : 0.04) * sweep, -1)
      if (r.over) {
        pole.set(s * (0.15 + 0.16 * roll) + 0.38 * bank, 0.23, -1)
        end.setFromEuler(angles.set(-0.13 * sweep, -s * 0.06, 0.32 * bank))
      } else end.setFromEuler(angles.set(-0.48 * sweep - (outside ? 0.52 * through : 0),
        -s * 0.06 - side * 0.24 * sweep, bank * 0.89))
      chain(l.thigh, l.knee, l.foot, l.upper, l.lower, l.a, l.b, w, hints[i], null, true)
      l.toe.rotation.x *= 1 - w

      // Keep the natural arm counter-swing on an unassisted step.
      if (r.over && !brace) continue
      angle(l.clavicle, 0, s * (0.1 + 0.12 * roll), s * (outside ? 0.18 : -0.11) * roll, w)
      shoulder(l.arm, l.clavicle)
      if (outside) {
        // Carry the free arm ahead for balance, then sweep back into a run.
        goal.copy(origin).add(direction.set(s * (0.12 + 0.23 * roll),
          -0.09 + 0.08 * roll - 0.17 * through, -0.25 - 0.17 * roll + 0.5 * through))
      } else {
        goal.subVectors(r.hand, r.pelvis).applyQuaternion(yaw)
        goal.y += 0.92 + 0.052
        // Approach from above and push up off the palm before recovery.
        direction.copy(origin)
        direction.x += s * 0.12
        direction.y -= 0.15 + 0.16 * through
        direction.z += 0.14 - 0.36 * smooth(-0.04, 0.28, f) + 0.41 * smooth(0.38, 0.64, f) - 0.55 * smooth(0.64, 1, f)
        goal.lerp(direction, 1 - contact)
      }
      pole.set(s * (0.6 + 0.26 * roll), -0.58, 0.83)
      direction.set(s * 0.18, -0.18 + (outside ? 0 : 0.04 * contact), -1).normalize()
      guide.set(-s, 0.06, 0)
      orient(end, direction, guide).multiply(rest.palm)
      chain(l.arm, l.elbow, l.hand, rest.arm, rest.forearm, rest.a, rest.b, w, hints[i + 2], rest.axis)
      l.poseHand(outside ? 0.34 : 0.36 - 0.32 * contact, w)
    }
  }
  return function climbPose(r, heading) {
    const now = r.age ?? r.time
    elapsed = active === r ? Math.abs(now - clock) : 1
    if (active !== r) relief.fill(0)
    active = r
    clock = now
    if (r.stem) return hug(r)
    if (r.kind === 'vault') return vault(r, heading)
    const [d, y, lateral, lean, twist, bank] = r.body
    const poseTime = r.poseTime ?? r.time
    const transfer = poseTime - r.press
    const roll = r.shoulderRoll
      ? r.shoulderRoll * smooth(0.322, 0.668, transfer) * smooth(0.987, 0.741, transfer)
      : 0
    // The traveler already blends from the outgoing stride. Mixing in
    // the idle stance too would slide the braced foot into the wall.
    // When retreating early, fade back over the time actually climbed.
    let enter = r.catchDuration ? 1 : smooth(0, 0.136, r.time)
    if (r.walkBlend && !r.cascade) {
      const peak = Math.max(0.001, (r.age + r.time) * 0.5)
      enter = r.reverse ? smooth(0, Math.min(0.136, peak), r.time) : 1
    }
    const exit = smooth(0, 0.114, r.duration - r.time)
    const w = enter * exit
    const brace = r.kind === 'step' ? 0 : smooth(0, 0.3, r.time) * smooth(0, 0.38, r.duration - r.time)
    Hips.position.lerp(goal.set(0, 0.92, 0), w)
    angle(Hips, -lean * 0.42, twist, -bank * 0.75, w)
    angle(Spine, -lean * 0.36, -twist * 0.87, bank * 0.47, w)
    angle(Chest, -lean * 0.22, -twist * 0.83, bank * 0.83, w)
    const look = lean * 0.58 + brace * (0.28 - 0.45 * smooth(r.press - 0.15, r.press + 0.32, r.time))
    angle(Neck, look * 0.43, twist * 0.23, 0, w)
    angle(Head, look * 0.57, twist * 0.28, bank * 0.21, w)
    // The body keeps turning after the route has fixed the holds.
    wallToActor.setFromAxisAngle(up, r.aim - heading)
    actorToWall.copy(wallToActor).invert()
    function relative(point) {
      goal.set(point[2] - lateral, 0.92 + point[1] - y, d - point[0]).applyQuaternion(wallToActor)
    }
    for (let i = 0; i < 2; i++) {
      const limb = limbs[i],
        s = limb.sign,
        rest = bind[i]
      const { arm, elbow, hand, clavicle, thigh, knee, foot } = limb
      const grip = r.points[i + 1],
        shoe = r.points[i + 3]
      relative(shoe)
      origin.copy(thigh.position).applyQuaternion(Hips.quaternion).add(Hips.position)
      parent.copy(Hips.quaternion)
      const lead = r.side === s
      const phase =
        r.kind === 'step' ? (r.time - r.press) / r.duration + 0.43 : (poseTime - r.press - 0.24) / 0.81
      const cursor = clamp(phase) * (bend.length - 1)
      const slot = Math.min(Math.floor(cursor), bend.length - 2)
      const k = lead ? 0 : 1
      const swing = bend[slot][k] + (cursor - slot) * (bend[slot + 1][k] - bend[slot][k])
      const fold = smooth(0.05, 0.45, goal.y)
      const wall = brace * smooth(0.46, 0, phase)
      const out = 0.12 + wall * (0.12 + 0.17 * fold) + swing * fold
      const tuck = lead || !r.tuck ? 0 : r.tuck * smooth(-0.36, 0.12, phase) * smooth(0.9, 0.65, phase)
      pole.x = s * (out - 0.44 * tuck)
      end.setFromEuler(angles.set(shoe[3], -s * (0.07 + 0.45 * out), -s * 0.055 * wall)).premultiply(wallToActor)
      const landing = exit < 1 && !r.cascade ? limb : null
      chain(thigh, knee, foot, limb.upper, limb.lower, limb.a, limb.b, w, hints[i], null, false, landing)
      limb.toe.rotation.x *= 1 - w
      const reach = grip[4] * w
      const wrist = wrists[i]
      if (reach <= 0) {
        wrist.copy(hand.quaternion)
        continue
      }
      relative(grip)
      angle(clavicle, 0, s * (0.152 + (lead ? roll : 0)), s * clamp((goal.y - 1.22) * 0.55, -0.16, 0.314), reach)
      shoulder(arm, clavicle)
      const high = smooth(1.26, 1.82, goal.y)
      // Clear the rising knee by opening the elbow of the released hand.
      const free =
        s === r.side && r.kind !== 'step'
          ? smooth(0.128, 0.251, transfer) * smooth(0.98, 0.763, transfer)
          : 0
      const foldElbow = !lead && r.overhang ? r.overhang * smooth(0.4, 0.2, transfer) : 0
      pole.set(
        s * (0.86 - 0.28 * high + 0.36 * free - 0.85 * foldElbow),
        -0.53 + 1.05 * free + 0.46 * foldElbow,
        0.71 + 0.62 * foldElbow,
      )
      direction.set(-s * 0.12, grip[3] * 1.02 - 0.14, -1 + 0.73 * grip[3]).normalize()
      end.setFromUnitVectors(rest.fingers, direction)
      // Align both the forward finger axis and the palm's side axis.
      // A single-vector quaternion leaves the palm rolled toward its
      // little finger by roughly 40 degrees while supposedly loaded.
      // The keyed load fades back to the free-hand orientation on release.
      if (r.walkBlend && !r.cascade && r.kind === 'mantle' && grip[5]) {
        guide.set(-s, 0, 0).applyAxisAngle(direction, -grip[6])
        end.slerp(orient(target, direction, guide).multiply(rest.palm), smooth(0.72, 1, grip[5]))
      }
      end.premultiply(wallToActor)
      chain(arm, elbow, hand, rest.arm, rest.forearm, rest.a, rest.b, reach, hints[i + 2], rest.axis)
      // Follow a fast regrip without snapping the palm through the joint.
      if (elapsed < 0.1) hand.quaternion.copy(wrist.rotateTowards(hand.quaternion, 17 * elapsed))
      wrist.copy(hand.quaternion)
      // Keep the palm on its solved target and hook the tips under load.
      limb.poseHand(0.12 + (0.32 + .105 * reach) * grip[3], reach)
    }
  }
}
