// World-space profile shared by the rock mesh, the falling water and foam.
// Each shelf has a scalloped spill edge, shallow flutes and higher shoulders.
// The lower shelf projects further into the pool. Water travels towards -X.
const { abs, cos, sin, max, min } = Math
function shoulder(d) {
  const u = max(0, min(1, (abs(d) - .66) / .59))
  return u * u * (3 - 2 * u)
}

// At the back of the upper landing the rock rises steeply to the spring lip.
export function ledgeBack(z) {
  return 15.12 + .045 * sin(11 * z) + .024 * sin(21 * z)
}

export function ledgeFront(stage, z) {
  const d = z - 22
  const a = d + stage * 1.8
  const notch = .56 * sin(6.1 * a) + .29 * cos(13.4 * a + .61) + .15 * sin(27 * a)
  return (stage ? 14.06 : 14.77) + (stage ? .085 : .065) * notch +
    shoulder(d) * (.09 + .22 * sin(5.3 * a))
}

export function ledgeHeight(stage, x, z) {
  const d = z - 22
  const a = d + stage * 1.8
  const run = max(0, x - ledgeFront(stage, z))
  const flutes = .017 * sin(9 * a + run) + .009 * cos(19.8 * a - 2 * run) +
    .005 * sin(43 * a + run * 6)
  return (stage ? 1.05 : 1.69) + flutes + .125 * run + .017 * run / (.026 + run) +
    shoulder(d) * (.14 + .081 * cos(7.4 * a + 2 * run) + .039 * sin(12.8 * a - run))
}

// The wet face curls under the lip before broadening into a submerged foot.
// Evaluate in Y so submerged bubbles and emerging froth share the same wall.
export function ledgeWall(stage, y, z) {
  const front = ledgeFront(stage, z)
  const drop = max(0, ledgeHeight(stage, front, z) - y)
  const a = z - 22 + stage * 1.8
  const rib = .041 * sin(13 * a + .9 * drop) + .021 * cos(32 * a - 3 * drop)
  const seam = .041 * cos(17 * drop - 2.1 * a) + .014 * sin(36 * drop + a)
  return front + drop / (.06 + drop) * (.063 + rib + seam) - .21 * drop * drop
}
