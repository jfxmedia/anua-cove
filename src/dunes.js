// Root the creeping dune vegetation on the rendered triangles.
import { Vector3, Float32BufferAttribute } from 'three'
import { rng, land } from './coast.js'
import { geometry } from './geometry.js'
import { beachLilies } from './beach-lily.js'
import { floorSample } from './trail-floor.js'
import { valleyScrub } from './valley-forest.js'
const duneBeds = [
  ...valleyScrub,
  [254, -93.2, 2.05],
  [342, -78, 0.96],
  [370, 253, -1.05],
  [218, 204.4, -0.96],
  // Follow the dry berm of each pocket beach. Runners spread across the
  // margin and woody stems root farther inland along the last bearing.
  [528, -113, 3.09],
  [613, 12, -2.4],
  [606, 29, 3.02],
  [552, 116, -2.47],
  [549, 129, 2.87],
  [557, 217, -2.32],
]
// Additional stands on the dry berms of the outer island. Bearings follow
// the uphill normal of each shore. At exposed points only salt-pruned
// shrubs root in the limestone pockets. Runners stay on the sand.
export const outerBeds = [
  [117, -10, 1.27], [181, -43, 1.73], [214, -75, 0.66], [284, -78, 1.9],
  [363, -95, 0.87], [393, -136, 0.67], [456, -192, 1.47], [488, -175, 2.36],
  [474, 252, -1.42], [418, 267, -1.99], [328, 230, -1.77], [266, 239, -1.16],
  [170, 182, -1.06], [137, 171, -1.33], [89, 116, -0.85],
  [526, -156, 2.95, 0.54], [566, -86, 2.5, 0.46], [615, -58, 2.46, 0.56],
  [641, -16, -2.8, 0.42], [614, 54, 3.12, 0.53], [595, 82, -2.61, 0.49],
  [583, 166, 2.7, 0.57], [588, 180, 2.9, 0.46], [540, 236, -2.3, 0.54],
]
export function dunes(env, distant, beds = duneBeds) {
  const positions = [],
    indices = [],
    uv = [],
    colors = [],
    breeze = [],
    hinge = [],
    stats = {
      colonies: 0,
      ipomoea: 0,
      icaco: 0,
      hymenocallis: 0,
      lilyFlowers: 0,
      uvifera: 0,
    },
    heightAt = (f, u) => floorSample(env.floorPatches ?? [], f, u)?.y ?? land(f, u)
  function vertex(point, pivot, tile, s, t, color, tone, flex, id = 0) {
    positions.push(point.x, point.y, point.z)
    uv.push(((tile % 2) + 0.02 + 0.96 * s) / 2, ((tile >> 1) + 0.02 + 0.96 * t) / 2)
    colors.push(color[0] * tone, color[1] * tone, color[2] * tone)
    hinge.push(pivot.x, pivot.y, pivot.z, id)
    return breeze.push(flex) - 1
  }
  function quad(f, u) {
    indices.push(f - u - 1, f - 1, f, f, f - u, f - u - 1)
  }
  function stem(f, u, w, random, cosA = false) {
    const sinA = u.clone().sub(f).normalize(),
      anchor = new Vector3(-sinA.z, 0, sinA.x).normalize(),
      leaf = new Vector3().crossVectors(anchor, sinA),
      v = w < 0.018 ? 3 : 6,
      m = cosA ? [0.78, 0.74, 0.57] : [0.61, 0.82, 1.08]
    for (let E = 0; E <= 1; E++)
      for (let y = 0; y <= v; y++) {
        const b = (2 * Math.PI * y) / v,
          M = E ? random : w,
          H = (E ? u : f)
            .clone()
            .addScaledVector(anchor, M * Math.cos(b))
            .addScaledVector(leaf, M * Math.sin(b))
        if (y && E) {
          quad(positions.length / 3, v + 1)
        }
        vertex(H, f, cosA ? 2 : 3, 0.17 + (0.26 * y) / v, 0.2 + 0.58 * E, m, 0.85 + 0.13 * E, 0)
      }
  }
  for (const [f, u, w, scale = 1] of beds) {
    let anchor = function (v, m) {
        const E = f + v * cosA - m * sinA,
          y = u + v * sinA + m * cosA
        return new Vector3(E, heightAt(E, y), y)
      },
      leaf = function (v, m, E, y, b, M) {
        const H = m === 2,
          I = H ? 4 : 2,
          k = m === 0 ? 3 : 4,
          z = H ? heightAt(v.x, v.z) : 0,
          L = y * ([0.334, 0.507, 0.479][m] + (random() - 0.5) * 0.08),
          G = (random() - 0.5) * (H ? 0.27 : 0.94),
          F = 0.23 + random() * 0.48,
          R = 0.68 + 0.36 * random()
        for (let S = 0; S <= k; S++) {
          const Y = S / k,
            J = Math.sqrt(Math.max(0.001, 4 * Y * (1 - Y))),
            // Sea grape has a heart-shaped base. Cocoplum keeps an
            // elliptical blade, broadest just beyond the centre.
            N = L * (H ? 0.035 + Math.sin(2.42 * Y) ** 0.7 * (0.65 + 0.58 * Y)
              : m === 1 && !S ? 0.44 : m === 0 ? J * (0.86 + 0.24 * Y) : J)
          for (let O = 0; O <= I; O++) {
            const K = (2 * O) / I - 1,
              V = H ? (0.2 * (1 - Math.abs(K)) ** 4 + 0.12 * K ** 4) * Y ** 4
                : m === 1 && !S ? 0.084 * Math.abs(K) : 0,
              W = y * (Y - V) * Math.cos(b - (F * Y) / 2),
              Z = N * K * Math.cos(G),
              X = y * (H ? Y : Y - V) * Math.sin(b - (F * Y) / 2)
                + N * (K * Math.sin(G) + 0.18 * Math.abs(K)),
              $ = new Vector3(
                v.x + W * Math.cos(E) - Z * Math.sin(E),
                v.y + X,
                v.z + W * Math.sin(E) + Z * Math.cos(E),
              )
            if (H) {
              $.y += heightAt($.x, $.z) - z
            }
            if (S && O) {
              quad(positions.length / 3, I + 1)
            }
            vertex($, v, m, O / I, Y, M, R * (0.67 + 0.41 * Y), y * Y * Y * 0.68)
          }
        }
      }
    const random = rng(48213 + f),
      cosA = Math.cos(w),
      sinA = Math.sin(w)
    for (let v = 0; scale === 1 && v < 3 + (f % 3); v++) {
      const m = v % 2 ? -1 : 1
      let E = anchor(0.12 + random() * 0.88, (random() - 0.5) * 4)
      E.y += 0.009
      const y = w + (m * Math.PI) / 2,
        b = 7 + Math.floor(6 * random())
      for (let M = 0; M < b; M++) {
        const H = y + 0.39 * Math.sin(0.81 * M + v) + 0.36 * (random() - 0.5),
          I = 0.11 + random() * 0.12,
          k = new Vector3(E.x + I * Math.cos(H), 0, E.z + I * Math.sin(H))
        if (((k.y = heightAt(k.x, k.z) + 0.009), k.y < 0.46)) break
        stem(E, k, 0.005, 0.0045, true)
        const z = H + (M % 2 ? -1 : 1) * (0.9 + random() * 0.82),
          L = new Vector3(
            k.x + 0.042 * Math.cos(z),
            k.y + 0.036 + 0.05 * random(),
            k.z + 0.042 * Math.sin(z),
          )
        stem(k, L, 0.003, 0.002, true)
        leaf(L, 2, z, 0.055 + 0.045 * random(), 0.26 + random() * 0.4, [0.91, 1.06, 0.88])
        E = k
      }
      stats.ipomoea++
    }
    for (let v = 0; v < 3; v++) {
      const m = v === 2,
        E = m
          ? anchor(3.6 + random(), random() * 2 - 1)
          : anchor(1.35 + random() * 0.86, (v ? 1 : -1) * (0.66 + random() * 0.7))
      E.y -= 0.048
      const y = (m ? 1.96 + random() * 1.1 : 0.64 + random() * 0.44) * scale,
        b = random() * Math.PI * 2
      env.habitatSite?.(m ? 'uvifera' : 'icaco', E.x, E.y, E.z, y)
      if (y >= 1) {
        const tint = m ? [0.77, 0.75, 0.5] : [0.53, 0.7, 0.56]
        distant?.scrub(E.x, E.y, E.z, 1.26 * y, y, b, tint)
      }
      for (let M = 0; M < (m ? 3 : 4); M++) {
        const H = b + M * 2.4,
          // Spreading coastal cocoplum branches diverge close to the sand.
          I = (0.12 + random() * 0.23) * y,
          k = new Vector3(
            E.x + I * Math.cos(H),
            E.y + y * ((m ? 0.36 : 0.23) + random() * 0.3),
            E.z + I * Math.sin(H),
          )
        stem(E, k, y * 0.023, y * 0.012)
        const z = m ? 6 : 3
        for (let L = 0; L < z; L++) {
          const G = H + L * 2.4 + 0.65 * random(),
            F = E.clone().lerp(k, 0.62 + (0.38 * L) / (z - 1)),
            R = y * (0.21 + 0.18 * random()),
            S = new Vector3(
              F.x + R * Math.cos(G),
              F.y + y * (0.18 + 0.27 * random()),
              F.z + R * Math.sin(G),
            )
          stem(F, S, y * 0.009, 0.003)
          const Y = m ? 8 : 6
          for (let J = 1; J <= Y; J++) {
            const node = J / Y,
              N = F.clone().lerp(S, m ? node : 1 - (1 - node) ** 1.45),
              O = G + (J % 2 ? 1 : -1) * (0.6 + random() * 1.15),
              // Keep emerging leaves smaller on the youngest node.
              K = (m ? 0.159 + 0.088 * random() : 0.05 + 0.032 * random()) * (J === Y ? 0.8 : 1),
              V = J === Y && random() < 0.35,
              W = m ? (V ? [2.69, 0.46, 0.38] : [1.27, 0.92, 0.77]) : [0.72, 0.88, 0.94]
            leaf(N, m ? 1 : 0, O, K, -0.2 + 0.86 * random() + (0.39 * J) / Y, W)
          }
        }
      }
      if (m) {
        stats.uvifera++
      } else {
        stats.icaco++
      }
    }
    if (scale === 1) beachLilies(f, u, w, heightAt, env.brush, vertex, quad, stats)
    stats.colonies++
  }
  const c = geometry(positions, indices, uv, colors)
  c.setAttribute('breeze', new Float32BufferAttribute(breeze, 1))
  c.setAttribute('hinge', new Float32BufferAttribute(hinge, 4))
  const l = env.material('blade', ['FOLIAGE', 'LOCAL_COLOR', 'DOUBLE', 'BLADE', 'FLEX']),
    U = env.add(c, l, true, true)
  U.name = beds === duneBeds ? 'Dune vines, cocoplum and seagrape' : 'Outer berm and limestone scrub'
  U.userData.foliageRange = 46
  U.userData.tileSize = 5
  return stats
}
