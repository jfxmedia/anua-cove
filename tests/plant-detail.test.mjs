import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate } from 'node:timers/promises'
import { Box3, Texture, Vector3 } from 'three'
import sharp from 'sharp'
import { plantDetail, plantSize, plantRadii } from '../src/plant-detail.js'

const renderer = { capabilities: { maxTextureSize: 4096 } }
const view = { intersectsBox: () => true, containsPoint: () => true }
const pair = id => ({ [id]: new Texture(), [id + '-n']: new Texture() })
const origin = new Vector3()
function index(stream, name, x = 0) {
  const b = new Box3(new Vector3(x, 0, 0), new Vector3(x + 1, 1, 1))
  stream.track({ material: { name }, userData: {} })(b)
  return b
}

test('all close plant pairs have native four-channel maps with registered coverage and aspect', async () => {
  for (const id of Object.keys(plantRadii)) {
    const [width, height] = plantSize(id)
    assert.equal(Math.max(width, height), 4096)
    for (const suffix of ['', '-n']) {
      const name = 'public/assets/' + id + suffix + '-4k.webp'
      const m = await sharp(name).metadata()
      assert.deepEqual([m.width, m.height, m.channels], [width, height, 4], name)
    }
    if (['selva', 'bark', 'ficus'].includes(id)) continue
    const coverage = async suffix => sharp('public/assets/' + id + suffix + '.webp')
      .extractChannel(3).resize(128, 128, { fit: 'fill' }).raw().toBuffer()
    const lo = await coverage(''), hi = await coverage('-4k')
    assert(lo.reduce((sum, v, i) => sum + Math.abs(v - hi[i]), 0) / lo.length < 2, id)
  }
})

test('a turn keeps the base maps until both plates arrive and releases a cold pair', async () => {
  const tex = pair('musa')
  const done = Promise.withResolvers()
  let freed = 0
  const stream = plantDetail(renderer, tex, true, new URLSearchParams(), async id => {
    if (id === 'musa-n') await done.promise
    return { id, dispose() { freed++ } }
  })
  index(stream, 'musa', 9).expandByPoint(origin)
  stream.update(origin, view, 1080, 0)
  assert.equal(stream.stats().pending, undefined)
  stream.update(new Vector3(9, 0, 0), view, 1080, 500)
  await setImmediate()
  assert.equal(stream.stats().pending, 'musa')
  assert.equal(tex.musa.userData.plantDetail, undefined)
  done.resolve()
  await setImmediate()
  assert.equal(tex.musa.userData.plantDetail.id, 'musa')
  assert.equal(tex['musa-n'].userData.plantDetail.id, 'musa-n')
  stream.update(origin, view, 1080, 1500)
  assert.equal(freed, 0)
  stream.update(origin, view, 1080, 6500)
  assert.equal(freed, 2)
  assert.equal(tex.musa.userData.plantDetail, undefined)
  stream.dispose()
})

test('a failed companion plate and an interrupted load leave base colour and shadows usable', async () => {
  for (const interrupt of [false, true]) {
    let freed = 0
    const tex = pair('blade')
    const stream = plantDetail(renderer, tex, true, new URLSearchParams(), async id => {
      if (id === 'blade-n') throw Error('decode failed')
      return { dispose() { freed++ } }
    })
    index(stream, 'blade')
    stream.update(origin, view, 1080, 0)
    if (interrupt) stream.dispose()
    await setImmediate()
    assert.equal(freed, 1)
    assert.equal(stream.stats().failures, Number(!interrupt))
    assert.equal(tex.blade.userData.plantDetail, undefined)
    assert.equal(tex['blade-n'].userData.plantDetail, undefined)
    stream.dispose()
  }
})

test('mobile can raise the extra residency budget and desktop admits every close pair', async () => {
  const ids = ['blade', 'epiphyte', 'pachira', 'parlor', 'ridge']
  for (const [phone, query, count] of [[true, '', 3], [true, 'plantMiB=700', 4], [false, '', 5]]) {
    const tex = Object.assign({}, ...ids.map(pair))
    const stream = plantDetail(renderer, tex, phone, new URLSearchParams(query), async () => new Texture())
    for (const id of ids) index(stream, id)
    for (let frame = 0; frame < 7; frame++) {
      stream.update(origin, view, 1080, 300 * frame)
      await setImmediate()
    }
    assert.equal(stream.stats().loaded.length, count)
    stream.dispose()
    assert.equal(stream.stats().MiB, 0)
  }
  assert.equal(plantDetail(renderer, {}, false, new URLSearchParams('plantMiB=0')), undefined)
  assert.equal(plantDetail({ capabilities: { maxTextureSize: 2048 } }, {}, false, new URLSearchParams()), undefined)
})
