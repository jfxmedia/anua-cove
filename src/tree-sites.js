// Hand survey, in metres. Each row is x, z, height and the bearing of the
// open side of the crown, in radians from +X towards +Z. The coordinates
// are independent of the scatter seed, render profile and trail station IDs.
export const gumboLimbo = [
  // Crest and windward shoulders. Leave the highest point and tread clear.
  [733.1, 127.1, 4.3, 1.8],
  [722.3, 137.8, 4.9, 0.25],
  [690.3, 140.6, 5.8, -0.9],
  [661, 78.5, 5.4, -2.3],
  [673.6, 45.9, 6.1, 0.67],
  [624.8, 48.7, 5.6, -0.45],
  // Outer banks of the bends, away from the drainage hollows.
  [538.3, 60.6, 7.2, 0.84],
  [500.9, 53.1, 7.6, 2.61],
  [410.4, 70.6, 5.7, 1.48],
  [382.8, 112.3, 6.8, -0.6],
  [350.6, 125.7, 5.8, -1.98],
  [287.7, 116.2, 5.2, 0.62],
  [207, 56.1, 6.2, -1.37],
  [143.2, 66, 6.6, 2.25],
  [90.4, 61.1, 4.9, 1.7],
  // Reach across the outflow without roofing over the pool centre.
  [34.4, 64.45, 6.7, -0.85],
]

export const trumpetTrees = [
  // Light gaps in the upper forest. Small recruits are offset toward the
  // lit margin of their parent's gap, never directly under the same crown.
  [627.3, 123.4, 5.5, 2.4],
  [611.9, 92.9, 6.1, -1.24],
  [614.5, 91.7, 2.65, -0.37],
  [588.7, 98.8, 5.8, 2.52],
  [637.3, 65.7, 4.8, 0.84],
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
  [35, 55.4, 5.2, 0.74],
  [44.5, 56.7, 4.36, 1.93],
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
]
