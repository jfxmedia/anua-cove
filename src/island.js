import { bankSite } from './creek-site.js'
import { plantSize } from './fronds.js'
// Planted in world metres. Each patch has a long axis, a direction, a
// canopy count and an understory count. The edges deliberately overlap.
import { crossing, islandSurvey, land, rng } from './coast.js'

export const leePalms = [
  [-33, 5, 6.2, -2.1, 1.3, 3.6],
  [-36, 11, 8.8, -2.2, -2.2, 4.1],
  [-34, 14, 7.1, -1.4, 1.8, 3.3],
  [-37, 24, 8.5, -2.8, -1, 4.2],
  [-34, 29, 6.3, -3.1, 1.9, 3.5],
  [-38, 36, 8.6, -2.6, 1.2, 4.5],
  [-31, 44, 9.1, -2.4, -1.6, 3.5],
  [-34, 50, 7, -2.6, 1.9, 4],
  [-26, 54, 8.3, -2, 2.3, 4.3],
  [-22, 53, 6.2, 0, 2.2, 3.3],
  [-16, 57, 7.7, -3.1, 1.1, 4.1],
  [-9.7, 58, 7.5, 1.9, 2.7, 4.2],
  [-8, 56, 9, -1.6, 2.6, 4.5],
  [-3.8, 56, 6, 1.2, 2.1, 3.8],
  [4.7, 56.2, 8.8, -1.8, 3.1, 4.4],
  [6.9, 55.6, 7.1, 2, 3.4, 4.1],
  [13.4, 58, 6.6, 2.3, 1.3, 3.6],
  [22.5, 56, 9.5, -1.7, 2.9, 4.6],
  [27, 53, 7.3, 3.4, 1, 4.2],
  [33.8, 48, 6.8, 2.2, 1.5, 3.4],
  [35.7, 37, 10, 1.5, 2, 4.5],
  [37, 33, 6.4, 2.6, -1, 3.3],
  [35, 25, 8.1, 1.8, -2.1, 4.2],
  [34, 22, 7.8, 2.7, 1.7, 3.7],
  [38, 13, 8.2, 2.1, -2.3, 4.1],
  [37.6, 5, 6, 1.5, -2.1, 3.4],
  [35, -7, 7.6, 3, 1, 4.2],
  [-34, -12, 7.1, -2, -1, 3.7],
]

// A low broad Cavendish, a taller green cooking type, a waxy red form.
// Mature stem height, bearing to the opening, daughter growth, fruiting.
const trailMats = [
  [0, -2.95, 23.7, 1.72, 0.24, 0.43, true],
  [2, 2.2, 26.8, 2.46, 2.7, 0.61, false],
  [1, 3.64, 29.1, 3.62, 1.76, 0.24, true],
  [0, 1.7, 35, 1.56, 2.67, 0.65, false],
  [2, -7, 39, 2.53, 0.06, 0.31, true],
  [1, -8.82, 40.4, 3.9, -0.2, 0.6, false],
  [0, -5.2, 46.6, 1.94, -0.53, 0.52, true],
  [1, 0.9, 47, 2.8, 3.22, 0.29, false],
  [2, 3.9, 51.2, 2.3, -2.91, 0.45, false],
  [0, 12.8, 23.2, 1.8, 1.37, 0.31, true],
  [1, 14.9, 24.55, 3.37, 2.52, 0.65, false],
  // This mat needs the upper shoulder to clear the next mat's daughter.
  [2, 23, 32, 2.7, 1.16, 0.51, true, 3.2],
  [0, 22.1, 33.7, 1.53, -1, 0.24, false],
  [1, 26, 44.8, 3.72, -2.7, 0.35, true],
  [0, -21, 19, 1.44, 1, 0.72, false],
  [1, -22.9, 20.5, 3.3, -0.9, 0.46, true],
  [2, -26, 32, 2.08, 0.9, 0.29, false],
  [0, -21, 45.3, 1.69, 2, 0.65, true],
  [2, -19.5, 46.6, 2.8, 1.84, 0.27, false],
]

// Openings surveyed in the existing island sky field, two metres above
// ground. Keep these out of gap() so planting them never rerolls the forest.
// The last column counts young suckers in addition to mother and daughter.
export const mats = [
  // Leave room for the daughter stem beside each relocated mother.
  ...trailMats.map(([id, x, z, h, a, age, fruit, room = 1.5]) =>
    [id, ...bankSite(x, z, room), h, a, age, fruit]),
  [1, -31, 51, 3.26, -0.57, 0.58, true, 3],
  [1, -27, 47, 2.93, 1.77, 0.42, false, 1],
  [0, -34, 24, 2.08, 2.84, 0.34, false, 2],
  [2, -18, 10, 2.54, -1.91, 0.57, false, 1],
  [0, -14, 45, 1.76, 0.64, 0.69, true, 3],
  [1, -3, 52, 3.23, 0.36, 0.51, false, 2],
  [2, 1, 41, 2.71, 0.25, 0.31, false, 2],
  [0, ...bankSite(28, 34, 1.5), 2.05, -0.53, 0.38, false, 0],
  [1, ...bankSite(33, 37, 1.5), 3.18, 0.54, 0.62, true, 2],
  [0, 34, 13, 1.84, -1.03, 0.72, false, 3],
  [2, 34, 19, 2.43, -0.27, 0.35, false, 0],
  [1, 33, 52, 3.46, 1.05, 0.49, false, 1],
]

export const stands = [
  // Windward headlands, dense western slope and a fern hollow
  [-31, -5, 9, 4, 1.42, 5, 38],
  [-29, 10, 10, 6, 1.06, 6, 46],
  [-19, 13, 9, 5, -0.56, 4, 23],
  [-28, 24, 11, 6, -0.57, 7, 42],
  [-15, 26, 9, 5, 0.51, 6, 33],
  [-32, 34, 9, 4, 1.69, 5, 34],
  [-18, 35, 10, 6, -0.2, 9, 46],
  [-27, 44, 10, 5, 0.44, 6, 39],
  [-17, 51, 9, 5, -0.48, 5, 33],
  // Both sides of the path. Leave light wells beside the banana mats.
  [-6, 26, 7, 3, 1.2, 3, 22],
  [-5, 33, 6, 4, 1.25, 3, 29],
  [-10, 43, 6, 4, 0.85, 5, 33],
  [-6, 51, 7, 5, 1.5, 5, 33],
  [0, 53, 4, 3, 0.13, 2, 20],
  [6, 23, 5, 4, 0.25, 3, 20],
  [6, 33, 6, 4, 1.32, 3, 28],
  [4, 41, 7, 4, 1.4, 4, 29],
  [8, 47, 7, 4, 1.83, 4, 22],
  // Spring uplands and the dry eastern ridge
  [31, -6, 10, 4, 1.51, 5, 29],
  [31, 8, 10, 6, 0.6, 4, 35],
  [21, 15, 10, 4, 1, 4, 30],
  [30, 22, 10, 5, 1.68, 6, 35],
  [17, 29, 9, 5, -0.59, 6, 43],
  [13, 37, 7, 5, 1.36, 6, 35],
  [29, 36, 10, 6, 1.18, 6, 40],
  [21, 41, 7, 5, 0.73, 4, 28],
  [29, 47, 8, 5, -0.7, 5, 28],
  [17, 50, 11, 5, -0.03, 8, 43],
  [11, 54, 6, 3, 0.01, 3, 22],
]
export function gap(x, z) {
  return (
    (z > 21 && Math.abs(x - crossing(z)) < 1.23) ||
    trailMats.some(([, a, b]) => (a - x) ** 2 + (b - z) ** 2 < 5.2)
  )
}

export function plantStands(env, broadleaf) {
  const rand = rng(67281)
  for (const [cx, cz, rx, rz, bearing, trees, cover] of stands) {
    const c = Math.cos(bearing),
      s = Math.sin(bearing)
    for (let i = 0; i < trees + cover; i++) {
      const a = rand() * 6.283,
        r = Math.sqrt(rand())
      const u = rx * r * Math.cos(a),
        v = rz * r * Math.sin(a)
      const x = cx + u * c - v * s,
        z = cz + u * s + v * c
      if (islandSurvey(x, z) < 0.48 || (z > 20 && Math.abs(x - crossing(z)) < 0.72)) continue
      if (i < trees) {
        if (gap(x, z) || env.colliders.some(o => {
          if (o.creek || o.upper) return false
          const site = o.survey ?? o
          return (site.x - x) ** 2 + (site.z - z) ** 2 < 2.2
        })) continue
        broadleaf(x, z, i === 0 ? 12.8 : 5.2 + rand() * 5.3)
        continue
      }
      const sun = gap(x, z) || r > 0.8
      const species = sun ? ['calathea', 'arum', 'fern'] : ['fern', 'fern', 'arum']
      const id = species[i % 3],
        h = (sun ? 0.68 : 0.45) + rand() ** 1.4 * (sun ? 1.68 : 1.16)
      const tone = 0.61 + 0.47 * rand()
      const [X, Z] = bankSite(x, z, 0.21 + 0.13 * h)
      env.batch(
        id + '-lo',
        env.material(id, ['DOUBLE', 'FOLIAGE', 'SOFT']),
        X,
        land(X, Z) - 0.029,
        Z,
        ...plantSize(id, x, z, h),
        rand() * 6.28,
        [tone * 0.91, tone, tone * 0.84],
        h > 1.05,
        false,
      )
    }
  }
}
