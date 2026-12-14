import test from 'node:test'
import assert from 'node:assert/strict'
import { BoxGeometry, Matrix4 } from 'three'
import { StoneProfile, ContactHistory } from '../src/rock-contact.js'
import { dryingRate, Swash } from '../src/swash.js'

test('a rotated scan is sampled in world metres and a submerged top is below the wave', () => {
  const profile = new StoneProfile(16)
  const geometry = new BoxGeometry(1.5, 0.36, 0.46)
  const pose = new Matrix4().makeRotationY(Math.PI / 2).setPosition(-4, -0.03, -1)
  profile.capture(geometry, pose)
  const [base, top] = profile.at(-4, -0.43)
  assert(Math.abs(base + 0.21) < 0.002 && Math.abs(top - 0.15) < 0.002)
  assert(base < 0 && top > 0 && top < 0.2)
  assert.equal(profile.at(-3.5, -1), null)
  assert.equal(profile.at(-4, -1.82), null)
  assert.equal(profile.at(-20, 3), null)
  const contact = new ContactHistory(384, 144)
  contact.survey(profile)
  const index = (x, z) => Math.floor((x + 24) * 8) + 384 * Math.floor((z + 12) * 8)
  assert.equal(contact.active[index(-4, -1)], 2)
  assert.equal(contact.active[index(-3.65, -1)], 1)
  assert.equal(contact.active[index(-3, -1)], 0)
})

test('successive breakers build saturation, sheen drains, pores retain water longer in shade', () => {
  function cycle(hour) {
    const m = new ContactHistory(1, 1)
    const step = (n, wet) => {
      for (let i = 0; i < n; i++) {
        m.begin(0.05, dryingRate(hour))
        m.soak(0, wet ? 0.16 : -0.21, wet ? 0.61 : 0, wet ? 0.28 : 0, wet ? 1 : 0)
      }
    }
    step(5, true)
    const once = m.dose[2]
    assert(once > 0.24 && m.dose[3] > 0.76)
    for (let j = 0; j < 3; j++) {
      step(18, false)
      step(5, true)
    }
    const saturated = m.dose[2]
    assert(saturated > once + 0.35)
    assert(m.dose[4] > 0 && m.dose[10] === 0)
    step(65, false)
    assert(m.dose[3] < 0.08 && m.dose[2] > saturated * 0.78)
    step(450, false)
    return m.dose[2]
  }
  assert(cycle(6.6) > cycle(12) + 0.2)
})

test('spray hits one face, flows down and clears on reset without disturbing the bed', () => {
  const m = new ContactHistory(2, 1)
  m.signal.set([146, 125, 46, 153])
  m.splash(-1, 0.384, -2, 0.009)
  assert(m.dose[13] > 0.2 && m.dose[9] === 0)
  m.begin(0.05, 1)
  m.soak(0, -0.1, 0, 0, 0)
  assert(m.dose[9] > 0 && m.dose[11] === 0)
  assert(m.bytes[13] > 0 && m.bytes[9] > 0)
  m.reset()
  assert(!m.dose.some(Boolean) && !m.bytes.some(Boolean))
  assert.deepEqual(Array.from(m.signal.slice(0, 4)), [128, 0, 46, 128])
})

test('returning drops feed the existing transported foam field and remain bounded', () => {
  const s = new Swash(true)
  const { x, z, i } = s.cells.find((c) => c.y < -0.17 && Math.abs(c.x) < 1)
  s.bubbles(x, z, 0.55)
  assert(s.foam[i] > 0.2 && s.data[4 * i + 1] > 50)
  for (let n = 0; n < 100; n++) s.bubbles(x, z, 1.6)
  assert(s.foam[i] <= 1 && s.foam[i] > 0.95)
  s.reset()
  assert.equal(s.foam[i], 0)
  assert.equal(s.data[4 * i + 1], 0)
})
test('offshore spray bubbles fade outside the flow cells and disappear on reset', () => {
  const sea = new Swash(true)
  const x = -2.76,
    z = -7.69
  const i = Math.floor(((x + 24) * sea.w) / 48) + sea.w * Math.floor(((z + 12) * sea.w) / 48)
  const coverage = () => sea.data[i * 4 + 1]
  assert.equal(sea.advected[i], 0)
  sea.update(1)
  sea.bubbles(x, z, 1)
  const full = coverage()
  assert(full > 80)
  sea.update(1.42)
  assert(coverage() > 0 && coverage() < full / 2)
  sea.update(3.5)
  assert.equal(coverage(), 0)
  assert.equal(sea.offshoreFoam.size, 0)
  sea.bubbles(x, z, 1)
  sea.reset()
  assert.equal(coverage(), 0)
  assert.equal(sea.offshoreFoam.size, 0)
})
