// Transfer the fixed inlet once. Preserve JS precision without cloning
// thousands of records or dragging their Wasm coefficient views along.
const inletStride = 4
export function packInlet(mouth) {
  const data = new Float64Array(mouth.length * inletStride)
  let j = 0
  for (const a of mouth) {
    data[j++] = a.i
    data[j++] = a.angle
    data[j++] = a.relax
    data[j++] = a.factor
  }
  return data
}

export function unpackInlet(data) {
  const mouth = []
  for (let j = 0; j < data.length; j += inletStride) {
    mouth.push({ i: data[j], angle: data[j + 1], relax: data[j + 2], factor: data[j + 3] })
  }
  return mouth
}

// One transferable packet, never a view into the renderer's Wasm memory.
// The solver overwrites next, mass and flux scratch on every substep.
// Input ends with wave phases; output ends with the solver's last head
// (bed + pre-step depth). These tails are never needed at the same time.
export function poolPacketSize(cells, phaseBytes) {
  return (4 * 8 + 4 * 4) * cells + Math.max(8 * cells, phaseBytes)
}

function poolFields(pool, packet, write, result) {
  let offset = 0
  function copy(field) {
    const slot = new field.constructor(packet, offset, field.length)
    if (write) slot.set(field)
    else field.set(slot)
    offset += field.byteLength
  }
  const { depth, u, v, c, head } = pool.model
  copy(depth)
  copy(u)
  copy(v)
  copy(c)
  copy(pool.previousDepth)
  copy(pool.front)
  copy(pool.shear)
  copy(pool.curl)
  // Every dispatch runs at least two substeps. JS and Wasm both rebuild
  // head before using it, but the completed head is observable on return.
  if (result) copy(head)
  return offset
}

export function poolInput(pool, packet, write) {
  return poolFields(pool, packet, write, false)
}

export function poolResult(pool, packet, write) {
  return poolFields(pool, packet, write, true)
}

export function poolState(pool) {
  const { time, stats, strikes, strikeHistory, breaker } = pool
  return { time, stats, strikes, strikeHistory, breaker, modelStats: pool.model.stats }
}

export function applyPoolState(pool, state) {
  pool.time = state.time
  Object.assign(pool.stats, state.stats)
  Object.assign(pool.model.stats, state.modelStats)
  Object.assign(pool.breaker, state.breaker)
  pool.strikes.splice(0, pool.strikes.length, ...state.strikes)
  pool.strikeHistory.splice(0, pool.strikeHistory.length, ...state.strikeHistory)
}
