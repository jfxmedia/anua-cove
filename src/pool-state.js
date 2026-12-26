// One transferable packet, never a view into the renderer's Wasm memory.
// The solver overwrites next, mass and flux scratch on every substep.
export function poolFields(pool, packet, write) {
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
  copy(head)
  copy(pool.previousDepth)
  copy(pool.front)
  copy(pool.shear)
  copy(pool.curl)
  return offset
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
