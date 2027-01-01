import { test } from 'node:test'
import assert from 'node:assert/strict'
import { binary } from '../src/shore-binary.js'
import { surveyScratchBytes, surveyWorker } from '../src/survey-worker.js'

// The first rendered frame can bind a roaming window before workers start.
// Observe the actual initialization packet sent to the persistent worker.
test('survey worker starts with fixed boundary weights only', () => {
  const size = 16, count = 8, n = size * 2
  const cells = Array.from({ length: count + 1 }, (_, i) => ({
    i: i < count ? i : size,
  }))
  const contact = {
    signal: new Uint8Array(4 * n), active: new Uint8Array(n),
    dose: new Float32Array(12 * n), bytes: new Uint8Array(12 * n),
    changed: new Int32Array(96),
  }
  contact.active[3] = 1
  const s = {
    w: 4, h: 8, pages: 2, pageSize: size, cells, sectors: { firstOuter: count },
    contact, advected: new Uint8Array(n).fill(1),
    data: new Uint8Array(8 * n), current: new Uint8Array(4 * n),
  }
  s.front = s.data.subarray(4 * n)
  for (const key of [
    'film', 'wet', 'velocityX', 'velocityZ', 'previousHeight',
    'runup', 'drain', 'surge', 'foam', 'nextFoam',
  ]) s[key] = new Float32Array(n)

  const site = Float64Array.from({ length: 9 * cells.length }, (_, j) => (j + 1) / 100)
  // Three separately owned fixed basins; full and partial links.
  const connections = [
    { indices: new Uint32Array([1, 5]) },
    { indices: new Uint32Array([4]) },
    { indices: new Uint32Array([2]) },
  ]
  const fixed = [1, 5, 4, 2]
  const staticWeights = [0, 1, 0.25, 0, 0.875, 0.5, 0, 0, 0]
  for (let i = 0; i < cells.length; i++) site[9 * i + 7] = staticWeights[i]
  const staticSites = site.slice(0, 9 * count)
  const originalWorker = globalThis.Worker
  let init
  globalThis.Worker = class {
    postMessage(data, transfer) {
      init = structuredClone(data, { transfer })
      for (const field of ['boundary', 'active', 'sites', 'coefficients', 'train'])
        assert.equal(data[field].buffer.byteLength, 0, 'transfer ' + field)
    }
    terminate() {}
  }
  try {
    for (const moving of [false, true]) {
      // Roaming couples both pages. Only the home page is captured.
      if (moving) {
        site[9 * 3 + 7] = 1
        site[9 * 6 + 7] = 0.37
        site[9 * 8 + 7] = 0.91
      }
      const live = site.slice()
      const coeff = new Float32Array(3 * cells.length).fill(7)
      const train = new Uint8Array(4).fill(2)
      const worker = surveyWorker(s, null, site, coeff, 3, train, 4, connections)
      assert(worker)
      try {
        assert.deepEqual(Array.from(init.boundary), fixed)
        assert.equal(contact.active[3], 1)
        assert.equal(init.active[3], 1)
        assert.equal(coeff[0], 7)
        assert.deepEqual(init.coefficients, coeff.slice(0, 3 * count))
        assert.equal(train[0], 2)
        assert.deepEqual(init.train, train)
        assert.deepEqual(init.sites, staticSites)
        assert.deepEqual(site, live, 'never change the live local solver weights')
        // The moving grid can scroll, unbind and bind again after init.
        // The persistent worker owns the same fixed copy throughout.
        site[9 * 3 + 7] = 0
        site[9 * 7 + 7] = 0.8
        assert.deepEqual(init.sites, staticSites)
        site.set(live)
      } finally {
        worker.stop()
      }
    }
  } finally {
    if (originalWorker === undefined) delete globalThis.Worker
    else globalThis.Worker = originalWorker
  }
})


test('native reply scatter matches JS across block seams, both foam sides and unsurveyed gaps', t => {
  const module = new WebAssembly.Module(Buffer.from(binary, 'base64'))
  const wasm = new WebAssembly.Instance(module).exports
  const surveyOffset = wasm.__heap_base.value
  const size = 16384, n = 2 * size
  let end = surveyOffset + surveyScratchBytes, calls = 0, packetSize
  wasm.memory.grow(72)
  const { buffer } = wasm.memory
  const take = (Type, length) => {
    const view = new Type(buffer, end, length)
    end += view.byteLength
    return view
  }
  const contact = {
    signal: take(Uint8Array, 4*n), active: take(Uint8Array, n),
    dose: take(Float32Array, 12*n), bytes: take(Uint8Array, 12*n), changed: take(Int32Array, 96),
  }
  const cells = []
  for (let i = 1; i < size - 16; i += 131) {
    for (let j = 0; j < 16; j++) cells.push({ i: i + j })
    contact.active[i] = 1
  }
  const s = {
    w: 128, h: 256, pages: 2, pageSize: size, cells, sectors: { firstOuter: cells.length },
    contact, advected: new Uint8Array(n).fill(1), data: take(Uint8Array, 8*n), current: take(Uint8Array, 4*n),
  }
  s.front = s.data.subarray(4*n)
  for (const key of ['film','wet','velocityX','velocityZ','previousHeight','runup','drain','surge','foam','nextFoam'])
    s[key] = take(Float32Array, n)
  const previous = globalThis.Worker
  t.after(() => {
    if (previous === undefined) delete globalThis.Worker
    else globalThis.Worker = previous
  })
  globalThis.Worker = class {
    postMessage(init) { packetSize = init.offset / 4 + 48 }
    terminate() {}
  }
  const api = {
    memory: wasm.memory,
    unpackSurvey(...args) { calls++; wasm.unpackSurvey(...args) },
  }
  const create = scratch => surveyWorker(s, module, new Float64Array(9*cells.length),
    new Float32Array(cells.length), 1, new Uint8Array(4), 4, [], scratch)
  const ref = create(), fast = create({ api, surveyOffset })
  t.after(() => { ref.stop(); fast.stop() })
  const fields = new Uint8Array(buffer, surveyOffset + surveyScratchBytes, end - surveyOffset - surveyScratchBytes)
  const packet = Uint32Array.from({ length: packetSize }, (_, i) => Math.imul(i+1, 0x9e3779b1))
  for (let i = 0; i < 2; i++) {
    fields.fill(0x69)
    ref.apply(packet)
    const expected = fields.slice()
    fields.fill(0x69)
    fast.apply(packet)
    assert(Buffer.from(fields).equals(Buffer.from(expected)), 'entire field memory including gaps')
    ;[s.foam, s.nextFoam] = [s.nextFoam, s.foam]
    packet.reverse()
  }
  assert(calls > 2, 'multiple native calls across blocks')
})
