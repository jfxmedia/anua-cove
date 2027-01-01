// Hand survey, in metres. Each row is x, z, height and the bearing of the
// open side of the crown, in radians from +X towards +Z. The coordinates
// are independent of the scatter seed, render profile and trail station IDs.
export const gumboLimbo = [
  // Crest and windward shoulders. Leave the highest point and tread clear.
  [455.5, 166.9, 4.3, 1.8],
  [473.5, 152.8, 4.9, 0.25],
  [453.7, 144.6, 5.8, -0.9],
  // Outer banks of the bends, away from the drainage hollows.
  [528.5, 56.7, 7.2, 0.84],
  [500.9, 53.1, 7.6, 2.61],
  [410.4, 70.6, 5.7, 1.48],
  [382.8, 112.3, 6.8, -0.6],
  [350.6, 125.7, 5.8, -1.98],
  [287.7, 116.2, 5.2, 0.62],
  [207, 56.1, 6.2, -1.37],
  [143.2, 66, 6.6, 2.25],
  [90.4, 61.1, 4.9, 1.7],
]

export const trumpetTrees = [
  // Light gaps in the upper forest. Small recruits are offset toward the
  // lit margin of their parent's gap, never directly under the same crown.
  [518, 65.5, 5.8, 2.52],
  [505.6, 49.5, 3.6, 2.1],
  [480.8, 55.1, 7.7, -0.42],
  [483.2, 52.7, 3.1, 0.06],
  [375.6, 67.3, 6.6, 1.4],
  [338.5, 70.3, 4.1, -0.7],
  [320.5, 128.9, 5.6, 1.32],
  // Moist, brighter gaps above the lowland forest and the cove saddle.
  [268.2, 96.1, 5.4, -0.51],
  [235.6, 106.8, 6.8, -2.96],
  [233.1, 105.1, 2.88, 1.5],
  [211.2, 90, 5.8, 2.48],
  [128.6, 58.7, 4.2, 2.32],
  [125.9, 60.3, 2.35, 1.41],
  [118.6, 57.5, 7.1, 2.15],
  [68.4, 52.7, 5.5, 0.71],
  [38, 55, 6.5, 1.72],
  // Pioneers on firm, lit shoulders above three of the wider pools.
  // Angle the young crowns toward the openings, leaving the water clear.
  [92, 36.7, 4.4, 1.76],
  [176, 44.7, 5.7, -0.86],
  [175.2, 38.9, 2.6, 1.83],
  [200.7, 49.4, 4.9, -1.96],
]

// Low salt-pruned crowns behind the wash line. Keep the sand fan and
// both mouths of the western trail open, including the starting view.
export const seaGrapes = [
  [-11.9, 7.9, 2.7, 2.21],
  [-9.2, 6.6, 1.42, 1.42],
  [11.1, 7.3, 2.25, 1.18],
  [16, 5.3, 1.62, 1.69],
  [-19.8, 59.2, 2.4, -1.13],
  [-16.7, 59.4, 1.3, -2.1],
  [16.8, 64.4, 2.65, -2.56],
  [13.7, 63.2, 1.88, -0.77],
  [62.1, 17.5, 2.5, 0.4],
  [72, 9, 1.58, 0.68],
  [75, 8.7, 2.84, 1.77],
  [79.8, 8.4, 1.84, 1.21],
  // Wind-pruned shrubs on limestone, leaning inland into the lee of each point.
  [531.7, -142, 1.34, 2.47],
  [636, -40, 1.53, 2.85],
  [638.2, -34, 1.16, 2.38],
  [607.6, 68, 1.65, -2.67],
  [602.9, 74, 1.08, -2.37],
  [583.1, 163, 1.7, 2.65],
  [585, 171, 1.19, -2.86],
  [591.1, 188, 1.4, -2.29],
]
