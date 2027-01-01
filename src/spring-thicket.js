import { Vector3 } from 'three'
import { land, rng } from './coast.js'
import { palmFronds } from './coastal-palms.js'
import { thicketLayer } from './thicket.js'
import { floorSample } from './trail-floor.js'
import { course, stationAt } from './upper-course.js'

const { atan2, cos, hypot, max, PI, sin } = Math
const source = course.at(-1)
const reach = 3.048

// Chamaedorea cataractarum. A half-scale feather gives about 30 cm
// pinnae and a 1.2 m frond. The crowns emerge directly from wet soil.
const cascade = {
  name: 'Cascade palm', petiole: .65, blade: 1.84, segments: 22,
  droop: .42, silver: .05, flex: .81, tint: [.54, .89, .84],
}

// Piper auritum. Short jointed stems lean into the opening above the
// palms. Alternate broad cordate leaves with an occasional pale spike
// opposite a leaf. The entire shoot yields together to a passing arm.
function hojaSanta(layer, root, bearing, lean, height, clear, random) {
  const axis = layer.pivot(root, .53)
  const nodes = [root]
  const azimuth = bearing + random() * 1.3 - .65
  const kink = .043 + random() * .04
  const count = 7 + Math.floor(3 * random())
  for (let i = 1; i <= count; i++) {
    const f = i / count, t = clear + (1 - clear) * f
    const a = azimuth + i * PI + .37 * (random() - .5)
    const run = lean * t * t
    const node = root.clone().add(new Vector3(
      cos(bearing) * run + kink * cos(a), height * t,
      sin(bearing) * run + kink * sin(a)))
    nodes.push(node)
    layer.site(axis, node, .035)
    const len = (.52 + .19 * random()) * (1 - .43 * f ** 4)
    layer.blade(node, axis, a, len, len * (.25 + .045 * random()),
      len * (.54 * f - .39), len * (.14 + .08 * random()), 1, .72 + .26 * f)
    if (i === count - 1 && random() < .42) {
      const tip = node.clone().add(new Vector3(-.09 * cos(a), .12 + .11 * random(), -.09 * sin(a)))
      const bend = tip.clone().lerp(node, .46)
      bend.y -= .026
      layer.stem([node, bend, tip], .004, [1.23, 1.15, .68], axis, .51)
    }
  }
  layer.stem(nodes, .019, [.65, .91, .47], axis, .63)
}

export function springThicket(env, lightAt, obstacles) {
  const palms = palmFronds(env, cascade)
  const shrubs = thicketLayer(env, rng(73259))
  const ledges = obstacles.filter(o => hypot(o.x - source.x, o.z - source.z) <
    reach + 2 + max(o.rx, o.rz))
  // Follow the waterline outwards until the roots clear the spring
  // buttresses. Leave the bare stone where no soil pocket is available.
  function pocket(along, side, margin) {
    const p = stationAt(source.s - along)
    for (let d = p.width + margin; d < p.width + 1.21; d += .11) {
      const x = p.x - p.tz * side * d, z = p.z + p.tx * side * d
      const y = floorSample(env.floorPatches ?? [], x, z)?.y ?? land(x, z)
      if (y < p.level + .052 || y > p.level + .62) continue
      if (ledges.some(o => o.shape ? o.shape.height(x, z) > y - .03 :
        hypot(x - o.x, z - o.z) < max(o.rx, o.rz) + .12)) continue
      return { root: new Vector3(x, y - .026, z), bearing: atan2(-p.tx * side, p.tz * side), d }
    }
  }

  // Offset the two banks so successive clumps extend across different
  // parts of the channel. Young crowns share the damp shelf of a parent.
  for (const [i, [side, at]] of [[1, .6], [-1, .59], [1, .78], [-1, .9]].entries()) {
    const random = rng(6512 + i)
    const count = 2 + (i % 2)
    for (let j = 0; j < count; j++) {
      const site = pocket(at * reach + [0, .19, -.23][j], side, .15 + .14 * random())
      if (!site) continue
      const { root, bearing } = site
      const growth = j ? .36 + .09 * random() : .49 + .05 * random()
      const angle = bearing + .85 * (random() - .5)
      const leaves = j ? 4 : 6
      for (let k = 0; k < leaves; k++) {
        const age = .86 * k / (leaves - 1)
        const a = angle + 2.4 * (k - leaves + 2) + .4 * (random() - .5)
        palms.leaf(root.toArray(), growth, age, a, random)
      }
    }
  }
  const stands = [[-1, .08], [1, .2], [-1, .52], [1, .77], [-1, .96], [-1, .25]]
  for (const [i, [side, at]] of stands.entries()) {
    const random = rng(34761 + i)
    const ledge = at < .4
    const site = pocket(reach * at, side, ledge ? 1.1 : .38 + .19 * random())
    if (!site) continue
    const { root, bearing, d } = site
    const light = lightAt(root.x, root.z)
    const lean = d * ((ledge ? 1.04 : .93) - .23 * light)
    for (const offset of [-.47, .12, .91]) {
      const height = 1.61 + .46 * random() - .27 * offset ** 2
      hojaSanta(shrubs, root, bearing + offset + .22 * (random() - .5),
        lean * (.86 + random() * .21), height, ledge ? .47 : .32, random)
    }
  }
  palms.finish(26)
  shrubs.finish({ name: 'Hoja santa', reflect: true })
}
