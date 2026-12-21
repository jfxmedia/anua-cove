// An island-wide breeze and shorter gusts. Weight the existing directions
// to turn the wind while keeping every crest continuous in world space.
// Distinct periods keep the breeze independent of the wave atlas loop.
// x, y are the amplitude multiplier and its lateral bias. z, w are their
// time derivatives, needed for the rise rate at every inlet and crest.
export function offshoreWind(t, out) {
  const breeze = 0.047 * t,
    gust = 0.109 * t,
    turn = 0.083 * t,
    veer = 0.173 * t
  out.x = 1 + 0.21 * Math.sin(breeze) - 0.09 * Math.sin(gust)
  out.y = 0.34 * Math.sin(turn) - 0.16 * Math.sin(veer)
  out.z = 0.21 * 0.047 * Math.cos(breeze) - 0.09 * 0.109 * Math.cos(gust)
  out.w = 0.34 * 0.083 * Math.cos(turn) - 0.16 * 0.173 * Math.cos(veer)
  return out
}
