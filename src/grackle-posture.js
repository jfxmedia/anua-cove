import { smooth } from './coast.js'

// Shared by the fixed clock's eye model and the articulated pose. Keep
// the simulation independent of whether the bird has been drawn yet.
export const sipPitch = 1.46

export function bodyScale(profile) {
  return (profile?.sex === 'female' ? 0.934 : 1) + 0.014 * Math.sin((profile?.id ?? 0) * 2.4)
}

export function cheekDip(flutter, phase) {
  return flutter ? flutter * (0.5 - 0.5 * Math.cos(2 * Math.PI * phase)) ** 2 : 0
}

export function bathBlink(dunk) {
  return smooth(0.43, 0.9, dunk)
}
