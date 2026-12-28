# Carib grackle in the western cove

Look at the sand just right of centre in the opening view. Stand still for a
feeding bout, then walk toward the bird to see it take off. After landing it
looks around before returning to the feeding area. A reload or world reset
starts the same bird on the beach again.

## Shape and movement

- [Measurements of Colombian Carib grackles, table 1](https://doi.org/10.1007/s43388-021-00070-1)
  give mean lengths of 25.4 cm for the body including the tail, 9.9 cm for
  the tail and 2.5 cm for the bill in 17 breeding males. Their mean span was
  34.3 cm. The model measures about 25 cm from bill to tail and opens to
  about 35 cm across.
- The [University of the West Indies species account](https://sta.uwi.edu/fst/lifesciences/sites/default/files/lifesciences/documents/ogatt/Quiscalus_lugubris%20-%20Carib%20Grackle.pdf)
  describes the male's violet-black sheen, yellow-white iris, wedge-shaped
  tail and V-shaped tail carriage in flight.
- [Lefebvre and colleagues](https://faculty.knox.edu/jtemplet/caribgrackle_imitation97.pdf)
  observed pecking and open-bill food handling. In the game the bird plants
  its feet, crouches, opens its lower bill and closes it at the sand.
- [Field work in Barbados](https://www.cambridge.org/core/books/abs/field-and-laboratory-methods-in-animal-cognition/carib-grackles-field-and-lab-work-on-a-tame-opportunistic-island-icterid/809BB648F682742AA5911F5C95D3128D)
  describes tame, exploratory birds. A nearby stationary observer can watch.
  A closing approach prompts flight sooner.

## Implementation

[grackle.js](../src/grackle.js) generates the original mesh at startup from
indexed body shapes, tapered segments and curved feather vanes. There are no
external bird assets or bake steps. The shoulder, elbow and wrist fold the
wings against the flanks. The two halves of the tail roll up in flight.
Legs solve for each foot on sand, stone and sloping sea-grape stems. The
opaque, mirror and moving shadow passes share the pose.

[shore-bird.js](../src/shore-bird.js) steps at 60 Hz on the island clock.
The feeding patch, rock ledges and registered branch sites stay within a
6.8 m radius around (−4.25, 2.25) in the western cove. Curved flights keep
their control points inside that boundary. The controller samples land,
solid surfaces and the shared water level. It leaves player and water
physics unchanged. The paused camera can move while the bird stays still.

The wingbeat timing, stride and escape distances are animation estimates.
Flights sample ground and rock clearance along the path. They can still
intersect leaves. The bird has no recorded calls.

Run `node --test tests/grackle.test.mjs tests/shore-bird.test.mjs` for
pose, contact, visibility, flight, retreat and replay checks.
