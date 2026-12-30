import { rng, smooth } from './coast.js'

// Motion, hearing and audio all use the same onset. The mixer can be
// disabled without changing the meaning or timing of a call.
export function resetVoice(b) {
  b.chatter = rng(b.seed ^ 0x259f)
  b.voice = null
  b.answerAt = Infinity
  b.call = 0
  b.nextCall = 2 + 14 * b.chatter()
  b.splashAt = -Infinity
}

export function vocalize(b, t, alarm = false) {
  if (!b.profile || b.day.roost) {
    b.call = 0
    return
  }
  const elapsed = t - (b.voice?.at ?? -Infinity)
  const ready = b.state === 'perch' || b.state === 'scan'
  const quiet = !b.preen && !b.bankVisit && !b.bite && !b.swallow && b.alarm < 0.08
  const reply = t >= b.answerAt && t < b.answerAt + 0.45 && elapsed > 4
  if ((alarm && elapsed > 1.8 && !(b.social?.copiedUntil > t)) ||
      ((reply || t >= b.nextCall) && ready && quiet && Math.abs(b.age - b.feedAt) > 1.2)) {
    const pitch = 0.92 + b.profile.id * 0.036 + 0.04 * b.chatter()
    b.voice = { at: t, kind: alarm ? 'alarm' : 'contact', source: { ...b.position }, pitch, reply: !alarm && reply }
    // The perched male's fan and throat display accompany a contact
    // phrase when he has just seen a female. A call through cover alone
    // supplies neither identity nor a reason for the visual display.
    if (!alarm && b.profile.sex === 'male' && b.site && t - b.social?.femaleSeen < 0.4 &&
        !Number.isFinite(b.feedAt) && !Number.isFinite(b.groomAt) && b.wet < 0.2) {
      b.displayAt = b.age
      b.decision = Math.max(b.decision, b.age + 0.85)
    }
    b.answerAt = Infinity
    b.nextCall = t + 12 + (1.4 - b.profile.sociability) * 23 * b.chatter()
    b.events.calls++
  }
  if (!b.voice) return
  const a = (t - b.voice.at) * b.voice.pitch
  const sharp = b.voice.kind === 'alarm'
  const period = sharp ? 0.105 : 0.148
  const phase = a % period
  b.call = a < period * (sharp ? 3 : 2) && (sharp || (ready && quiet))
    ? smooth(0, 0.016, phase) * (1 - smooth(period * 0.54, period * 0.89, phase))
    : 0
}

// Original synthesized approximation of the ringing two-note call and a
// shorter, rougher alarm. Cache the two mono buffers once per audio context.
export function grackleNote(ctx, sharp, rate) {
  const period = sharp ? 0.105 : 0.148
  const out = ctx.createBuffer(1, Math.ceil(period * (sharp ? 3 : 2) * rate), rate)
  const data = out.getChannelData(0)
  const random = rng(18066)
  let phase = 0
  for (let i = 0; i < data.length; i++) {
    const cycle = i / (rate * period)
    const a = cycle % 1
    const pitch = sharp ? 2650 - 990 * a : 1570 + 475 * Math.floor(cycle) + 620 * Math.sin(4.5 * a)
    phase += 2 * Math.PI * pitch / rate
    const envelope = smooth(0, 0.075, a) * (1 - smooth(0.35, 0.9, a))
    const rasp = (random() - 0.5) * (sharp ? 0.67 : 0.085)
    data[i] = 0.18 * envelope * (Math.sin(phase) + 0.46 * Math.sin(phase * 2.02) + rasp)
  }
  return out
}
