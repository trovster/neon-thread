import { SIDE } from './City.ts'
import type { City } from './City.ts'
import type { Flight } from './Flight.ts'
import { clamp } from './Noise.ts'

/** How far ahead it looks, in seconds. */
const AHEAD = 0.2
/** Flies the safe line: the title screen, `?bot` and the tests. */
export const pilot = (city: City, flight: Flight) => clamp((city.line(flight.s + flight.speed * AHEAD) - flight.x) / AHEAD / SIDE, -1, 1)
