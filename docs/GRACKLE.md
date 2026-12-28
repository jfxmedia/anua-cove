# First island animal: Carib grackle

The adult male Carib grackle (Quiscalus lugubris) is a roughly 27 cm tropical
American blackbird. The dark body, wedge-shaped tail, pale yellow iris and
violet-blue sheen are modeled from descriptive references, not copied or
downloaded photography. The authored mesh is original geometry in grackle.js.

- [University of the West Indies field account](https://sta.uwi.edu/fst/lifesciences/sites/default/files/lifesciences/documents/ogatt/Quiscalus_lugubris%20-%20Carib%20Grackle.pdf):
  Caribbean range, appearance, dimensions and behavior.
- [Parslew and Crowther, 2010](https://pubmed.ncbi.nlm.nih.gov/20732684/):
  multi-segment wing kinematics and folded upstroke.
- [Berg and Biewener, 2010](https://pubmed.ncbi.nlm.nih.gov/20435815/):
  stronger launch strokes and changing body / wing kinematics on landing.
- [Inspiration for wing design, 2017](https://pmc.ncbi.nlm.nih.gov/articles/PMC5493806/):
  intermittent flap-bound and flap-glide locomotion in small birds.
- [Cornell Lab, Sanderling](https://www.allaboutbirds.org/guide/Sanderling/):
  shorebirds track waves and eat prey exposed by backwash. Wave avoidance
  in Cove is a generalized hazard response, not a claim that this grackle
  exhibits the sanderling's specialized surf-edge feeding behavior.

The simulation uses an isolated fixed-step controller, depending on actual
terrain, geometric rock height samples, sea-grape branch path registration,
player distance, local shared swash level and seeded stochastic decisions.
It is not a scripted tour: the bird independently samples candidate feeding
patches and perches, remembers recent perches, detects unsafe water, retreats
or flies when alarmed, and resumes scan/peck/foraging after landing.
Flight paths use a bounded acceleration/deceleration arc with approximate
terrain clearance; they are not a computational aerodynamic fluid solver.

The runtime pose rig uses the same local-axis hierarchical rotation principle
as the traveler's procedural pose system. Distinct shoulder/elbow/wrist
segments drive primary and secondary feather vanes; an articulated neck and
tail balance the body; two-segment legs solve ground contacts and fold in
flight. The existing Blender/Rigify MCP toolchain is specifically built around
human swimmer bones and actions and cannot fit a bird unmodified. This
first bird is authored as original articulated mesh geometry and procedural
poses, with no imported human animation or external assets. It is lit in
Cove's common opaque, mirror and moving-shadow passes. Its iridescence
is a view-angle approximation rather than measured multilayer optics.

No external AI, network calls, new public asset library or paid service is
involved. The behavior module can support later species without changing
water or player physics. A fully rigged Blender bird master, collision-aware
canopy navigation, field-measured grackle gait and wingbeat kinematics,
species-specific calls and physical-device timing are future improvements.
