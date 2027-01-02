import assert from 'node:assert/strict'
import test from 'node:test'
import { kingfisher } from '../src/kingfisher.js'
import { kiskadees } from '../src/kiskadees.js'

const branch = (x, z) => ({ x, y: 0.55, z, yaw: Math.PI / 2, tx: x + 1, type: 'branch' })
const habitat = { surface: () => 0 }
const hunt = { fish: [], level: () => 0.2 }

for (const species of ['kingfisher', 'kiskadee']) {
  test(species + ' avoids a walker crossing a low escape route after launch, then lands', () => {
    for (const [hz, obstructed] of [[30, false], [60, false], [60, true]]) {
      const sites = [branch(0, 0), branch(12, 0)]
      const king = species === 'kingfisher'
      let closed = false
      const h = { ...habitat, blocked: (x, y) => closed && y < 1 && (x < 0.5 || x > 11.5) }
      const sim = king ? kingfisher(sites, h) : kiskadees([...sites, branch(1, 2)], h)
      const bird = king ? sim.bird : sim.birds[0]
      const player = { x: 6, y: 1.65, z: -4.14, vz: 3 }
      const water = { ...hunt, startle: { x: -1.8, y: 0, z: 0 } }
      const tick = t => king ? sim.step(t, 1 / hz, player, true, water)
        : sim.step(t, 1 / hz, player, null, true, water)
      tick(0)
      water.startle = null
      assert(king ? bird.state === 'fly' : bird.route?.escape)
      // Cross the midpoint once the bird has committed to its alarm flight.
      let nearest = Infinity, airborne = false
      for (let i = 1; i <= hz * 5; i++) {
        const t = i / hz
        closed = obstructed && t > 0.5 && t < 1.7
        player.z += player.vz / hz
        const { x, y, z } = bird
        tick(t)
        airborne ||= bird.air > 0.9
        if (closed && t > 1.5) assert(bird.y > player.y + 0.55)
        assert(Math.hypot(bird.x - x, bird.y - y, bird.z - z) < 12 / hz)
        if (bird.y < player.y + 0.55)
          nearest = Math.min(nearest, Math.hypot(bird.x - player.x, bird.z - player.z))
      }
      assert(nearest >= 0.85, 'body clearance ' + nearest)
      assert(airborne && bird.air === 0 && sites.includes(bird.site))
    }
  })
}

test('a walker entering the final kingfisher plunge stops contact and capture', () => {
  const king = kingfisher([{ ...branch(0, 0), y: 1, yaw: 0 }, branch(-6, 0)], habitat)
  const fish = { id: 0, active: true, x: 0, y: 0.16, z: 1, vx: 0, vz: 0 }
  const player = { x: 10, y: 1.65, z: 1 }
  const hunting = { ...hunt, fish: [fish], impact: () => assert.fail('false splash'),
    catchFish: () => assert.fail('unsafe catch') }
  const b = king.bird
  for (let i = 0; i < 360; i++) {
    if (b.state === 'dive' && b.y < 0.44) player.x = 0.1
    king.step(i / 60, 1 / 60, player, true, hunting)
  }
  assert.equal(b.events.pulls, 1)
  assert.equal(b.site.x, -6)
  assert.equal(b.air, 0)
})
