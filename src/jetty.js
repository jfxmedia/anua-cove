import { land } from './coast.js'
import { trunk } from './collisions.js'
import { addPilings } from './old-piling.js'

// Two rows on the old deck line. The middle shoreward-left socket is
// missing. All heights use the island datum. Positions are at the caps,
// including the lean of the broken members.
export function jetty(env) {
  const posts = [
    // x, z, cap y, radius, lean x/z, split, ledger remnant
    [2.93, -8.61, 0.64, 0.217, -0.18, 0.08, true],
    [5.31, -9.32, 1.19, 0.242, 0.11, -0.05, true, true],
    [4.39, -12.62, 1.48, 0.278, 0.035, 0.027, false],
    [3.62, -15.91, 0.32, 0.221, 0.12, -0.17, true],
    [1.14, -15.26, 1.32, 0.275, -0.036, -0.023, false],
  ].map(([x, z, top, radius, dx, dz, broken, stub], i) => {
    const base = land(x - dx, z - dz) - 0.52
    const post = { x, z, base, top, radius, dx, dz, broken, stub,
      yaw: -0.32 + 0.08 * Math.sin(i * 4.1), seed: 19013 + i * 451 }
    env.colliders.push(trunk(x - dx, z - dz, dx, dz, radius, top, 'piling', base))
    return post
  })
  const [shafts] = addPilings(env, posts)
  // The wreck straddles the two shore charts. Its vertices are already
  // in world space, so trace the real tide-line section on each page.
  // geometryContacts samples the moving intersections after this.
  const { flow } = env.swash
  for (let layer = 0; layer < flow.pages; layer++)
    flow.trace(shafts.geometry, 0, 0, 0, 1, 0, 1, layer)
  return posts
}
