import { showerAt, stormCloud, groundLoad } from './rain-cycle.js'
import { clamp, smooth } from './coast.js'
import { hourMs, wrapHour } from './day.js'
import { offshoreWind } from './sea-wind.js'

// Slow humidity and cloud bands pass independently of the faster island breeze.
// A fixed clock sample is replayable, including after a seek or a paused flight.
function airMass(hour, t, state) {
  const h = wrapHour(hour)
  // The cloud bank precedes the shower, then leaves before the creek
  // empties. Use the same history for wet leaves when seeking or resuming.
  const rain = showerAt(t)
  const cloud = stormCloud(t)
  const fair = clamp(.48 + .31 * Math.sin(.0093 * t + .38) + .21 * Math.sin(.0227 * t - .8))
  const overcast = fair + (1 - fair) * cloud
  const vapour = clamp(.55 + .30 * Math.sin(.0061 * t + .84) + .15 * Math.sin(.016 * t - .39))
  // Average the short gusts out of the mixing rate, but retain their lateral drift.
  const ventilation = smooth(.73, 1.27, offshoreWind(t, state).x + .06 * Math.sin(.109 * t))
  // Evening cooling starts near the floor. Persistent shelter makes dawn wetter.
  const dawn = 1 - smooth(6.35, 11.1, h)
  const evening = smooth(15.45, 18.65, h)
  const overnight = smooth(18.65, 29.7, h < 6 ? h + 24 : h)
  const cooling = h < 6 ? .72 + .28 * overnight : dawn + evening * (.72 + .28 * overnight)
  const humidity = clamp(.055 + .64 * cooling + .37 * vapour + .16 * overcast + .6 * rain)
  const mixing = ventilation * (1 - .41 * overcast)
  // Leaves can collect condensation in air that is still visibly clear.
  const supply = smooth(.275, .90, humidity - .15 * mixing)
  // A wet floor continues to supply vapour as the storm clears. Solar
  // heating disperses it sooner at midday than in the two cool shoulders.
  const residual = groundLoad(t) * (.045 + .09 * cooling)
  const fog = smooth(.50, .95, humidity + residual * (1 - humidity) - .21 * mixing) *
    (1 - .47 * mixing) * (.63 + .37 * Math.max(cooling, cloud))
  state.set(supply, fog, ventilation, overcast)
  return .19 + 1.23 * smooth(.15, 1, humidity)
}

export function forestWeather(hour, seconds, out, drift) {
  // Reconstruct residual surface water from a short history instead of a frame
  // accumulator. Fog can break first, leaving wet blades after a gust.
  const past = lag => {
    airMass(hour - 1000 * lag / hourMs, seconds - lag, out)
    return out.x
  }
  const retained = .29 * past(32) + .16 * past(101)
  const humidity = airMass(hour, seconds, out)
  out.x = .55 * out.x + retained
  // Integrate the wind harmonics, not the instantaneous velocity times the
  // elapsed clock. Otherwise a gust after a long play session teleports fog.
  const travel = f => (1 - Math.cos(seconds * f)) / f
  const along = seconds + .21 * travel(.047) - .09 * travel(.109)
  const across = .34 * travel(.083) - .16 * travel(.173)
  drift.set(.21 * along + .075 * across, -.075 * along + .21 * across)
  return humidity
}
