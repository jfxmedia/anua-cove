# Vegetation in Anua Cove

Use the path from the ocean to the lee beach as a scale reference. The player looks up through coconut crowns, walks between broad leaves and can get within centimetres of individual stems. The island combines tropical species from several regions. It is an art-directed setting. The names below identify botanical references and the source scans.

## Where to look

On a quiet morning, walk from the open beach to the creek and then leave the path in the foothills. Look for low ferns and arrowleaf groups under interlocking crowns, heliconias beside brighter gaps, and vines, fern mats and bromeliads on sheltered trunks. The [La Selva herb survey](https://pmc.ncbi.nlm.nih.gov/articles/PMC7597634/) found taller broad-leaved herbs at edges and large gaps, including several abundant heliconias. The [Tulum coastal inventory](https://conanp.gob.mx/conanp/dominios/tulum/biodiversidad.php) describes low, wind-pruned growth on exposed ground and taller plants on dunes. Follow runners across sandy berms and look for scattered cocoplum and sea grape in protected rock pockets. The four glades, cliff faces, path and swash zone should remain open.

Run `node tools/forest-survey.mjs` to count the planted scene before culling. It samples dry ground on a one-metre grid and visits each streaming cell once. The tree column covers mature eastern stems, ridge crowns, taller western trees and palms. Understory counts include soft plant instances and rooted thicket shoots. The floor column covers live plants in the moving grids. Shore colonies and tree attachments are reported separately. Occupancy counts eight-metre cells with at least one surveyed root. A root count alone cannot predict how much sky is visible.

Compared with `64f5af3`, the same 16.57 hectares more than six metres from the trail contain 14,932 understory sites, up from 13,062. Their distribution is patchier, with 82.2% of cells occupied compared with 85.0%. The number of mature eastern trees stays at 4,443. Twenty-four additional coastal colonies bring the total to 34. The living floor thins on exposed slopes and limestone. Interior floor occupancy stays at 98.8%. With the orchids and beach lilies, nearby plants use 114,285 contact hinges across the island, within the shared 384 × 384 table.

## Palms and flowering plants

The 132 coconut palms measure 6.0–14.8 m from soil to the highest blade. These are a mix of smaller trees. We kept the existing trunks, collision points and western skyline. Expanded green fronds have a median rib length of 3.72 m and reach 5.70 m. [Kew’s coconut descriptions](https://powo.science.kew.org/taxon/666160-1/general-information) and [NParks](https://www.nparks.gov.sg/florafaunaweb/flora/5/6/5618) informed the bare leaf stalk, leaflet widths, pointed tips and the quarter turn along the outer half of the rib. At `?start=palms` look up at the lower skirt. Each of the 107 individually modelled fronds carries 90–98 pairs of leaflets. Crown size now ranges from 20 to 28 fronds, with the original 23 in the foreground.

Three shorter species grow around the island. Each planting represents a snapshot of young palms at different stages.

| Species | Placement and identifying form |
| --- | --- |
| [Silver thatch (*Coccothrinax argentata*)](https://levypreserve.org/plant-listings/coccothrinax-argentata/) | Three grow on the sandy edge of the cove scrub, including a smaller palm seaward of its taller neighbour. A fourth grows behind the lee beach. A thin single cane carries deeply split, drooping fans with dark upper surfaces and silvery undersides. |
| [Buccaneer palm (*Pseudophoenix sargentii*)](https://efloras.org/florataxon.aspx?flora_id=1&taxon_id=222000315) | Three solitary palms occupy gaps in [dry coastal woodland](https://levypreserve.org/plant-listings/pseudophoenix-sargentii/), one on each side of the cove and one inland of the lee beach. The young trunk is swollen and ringed. Stiff blue-green leaflets leave the twisting rachis in groups of three to five. |
| [Paurotis (*Acoelorraphe wrightii*)](https://ucanr.edu/sites/default/files/2025-03/Acoelorrhaphe%20wrightii%20Nomenclature%20and%20Typification%20317874.pdf) | One clump grows beside the falls pool and two on [moist banks](https://blogs.ifas.ufl.edu/charlotteco/2025/02/12/mr-wrights-palm/) upstream. Short clumps carry green fans with broader joined centers and toothed petioles. |

The [root sites and stem heights](../src/coastal-palms.js) come from a survey of terrain, surrounding vegetation and obstacle clearance. At planting, each crown samples four directions across its reach. For the two dry species, lower ground and less woodland cover suggest a gap. For paurotis, the open side faces the channel. Stems bend slightly and more fronds point into that opening. These cues approximate side light. The game keeps the roots fixed and uses the same forms on both graphics profiles.

The [young silver thatch photographed at Fairchild](https://idtools.org/palm_id/images/Coccothrx_argent_young93107.jpg) shows overlapping fans with long, hanging ends. On Anua the silver thatch carries 21–22 fans. Small groups of fingers curve together. The [paurotis clump](https://idtools.org/palm_id/images/Acoelor_cluster_pja.jpg) shows how upright spears and cupped upper leaves rise above drooping green and dry leaves. Four canes share 44–48 fans, with fewer on young shoots.

The [buccaneer photograph](https://idtools.org/palm_id/images/Pseudo_habit_pja.jpg) shows a stout crownshaft and steep ranks of overlapping pinnae. The island trees retain 18–20 fronds. Each has up to 52 leaflet pairs, clustered in groups of three to five with different insertion angles. These counts are artistic choices for a full crown. Actual crown density varies with age and growing conditions.

All ten plantings use 96,843 triangles and 300 independent hinges including the unopened spears. The limit of 100,000 triangles covers all three species combined. The extra leaves share their existing meshes and texture bindings. Variation in foliage uses its own random stream so changing the crown does not move the canes.

Run `python tools/megascans/coastal.py originals/megascans` with the [Megascans dependencies](#megascans) and the Palm Leaves and Tropical Palm archives from scans.json. Two 512 × 1024 WebPs replace the former small bark pair. The first three vertical strips fit fans, the next three fit pinnae, then come straw and petiole. Keep each triangle inside its strip. Color alpha cuts forked ends and torn margins. The other map carries tangent XY, roughness and transmission. Each strip uses registered scan detail with an authored silhouette, midrib and pigment. The scans provide palm surface detail. The species shapes come from the field references above. The stems share the island's Palm Bark material and its optional 4K detail. Rebuild the lighting and leaf shelter after geometry edits.

Each furled spear has its own stiffer contact spring. Low fronds grow uphill where the bank crosses their normal spread. Each open frond has a contact spring at its base, collision samples along its stalk and blade, and stronger motion toward the tips. Shelter, wind direction and the passing shower field control the canopy motion. The site rain rate drives seeded impacts and retained water drives sag. Exposed fronds turn with the gust while sheltered ones move less. The [palm petiole measurements](https://iieta.org/download/file/fid/48304#page=1) and [leaf impact study](https://journals.aps.org/prapplied/abstract/10.1103/PhysRevApplied.3.044019) inform the motion. Compliance and displacement are visual tuning choices. Placement, contact geometry and animation are shared by the desktop and handheld paths.


At `?start=pocket` look along the sandy berm for [beach spider lilies](https://plantdatabase.kpu.ca/Plant/hyla). They occur on gentle slopes above the wash, clear of paths. Two ranks of arching strap leaves surround a bare flower stem. The six white segments curl back around a cup with yellow anthers. The planted scene includes 47 bulbs with 37 flowers.

Look around two metres up damp trunks for [cockleshell orchids](https://powo.science.kew.org/taxon/urn%3Alsid%3Aipni.org%3Anames%3A1001247-1/general-information). A short, swollen stem supports two or three leathery leaves. Five narrow ribbons hang below the dark upper lip of each flower. The survey finds 49 plants with 57 open flowers. Each orchid and each lily has one contact pivot and shares the existing bark garden or dune material.

## Along the upper creek

Above the falls the banks follow the [riparian zones in El Yunque](https://www.govinfo.gov/content/pkg/GOVPUB-A13-PURL-gpo122818/pdf/GOVPUB-A13-PURL-gpo122818.pdf#page=100). Moss grows on shaded rock faces. Sedges and low ferns fill wet pockets, with larger herbs and flexible shrubs rooted higher up. The broad pools leave space above the water. At the source, hoja santa and cascade palms arch across the last three metres.

Cocoplum and sea grape colonize the exposed coastal slope below the lower valley. Taller stands take over behind them. Rebuild the light maps when [bank planting](../src/upper-flora.js) or [coastal stands](../src/valley-forest.js) change.

## Shade, leaf water and fog

At `?start=spring&hour=6.4`, compare the low leaves around the creek with exposed palms, then revisit at noon and at 17.8. Enclosure and the local moisture field deepen greens without repainting red spathes, dead litter or silver leaf backs. The [plant finishes](../src/leaf-weather.js) tune colour, retention, beading, film and scale by material and atlas region. These are artistic choices. [Taro wetting measurements](https://pmc.ncbi.nlm.nih.gov/articles/PMC6976613/) informed the round beads on taro. Ferns show more of a film.

[Forest weather](../src/forest-weather.js) uses the island clock, simulated cloud and humidity bands and the island breeze. [Tropical valley fog observations](https://www.sciencedirect.com/science/article/abs/pii/S0168192310002911) informed the overnight build-up in sheltered hollows. Evening cooling starts another cycle. The volume drifts with the breeze and thins with exposure. Condensation includes samples from 32 and 101 seconds earlier so leaves can stay wet as the air clears. A time jump reconstructs the same weather at the same hour and simulation time.

Run `node tools/leaf-water.mjs` to rebuild the repeating water texture. Red and green store the cap normal, blue stores thickness and alpha sets the wetting threshold. The layer follows the moving leaf and fades into the film with distance and pixel size. It leaves the underlying Megascans maps, opacity and shadow cutouts intact. Reachable ginger and taro tips also carry separate droplets that can fall and splash.

## Branches and leaf surfaces

The spreading and upright Pachira variants bend the wood first. Each leaf cluster turns as a unit around its original attachment so the bend preserves the vein spacing. Ramón boughs rise from the trunk and spread into a rounded crown, following the [silviculture guide, p. 144](https://www.fao.org/fileadmin/user_upload/training_material/docs/Guias%20silviculturales%20de%2023%20especies.pdf#page=144). A terminal cluster follows the last section of wood on its own branch.

Look under a [mature resurrection fern](https://plants.ces.ncsu.edu/plants/pleopeltis-michauxiana/) for brown spore clusters. The shader estimates their position from amber markings in the existing texture. The [absorbent scales of air plants](https://plants.ces.ncsu.edu/plants/tillandsia/) inspired the silver dry finish and greener wet tissue. Emerging ferns, maidenhair and spikemoss have separate responses to moisture. The undersides of banana and heliconia blades have a pale waxy bloom. Green banana peels use an opaque strip of the existing sheath texture with darker flower ends.

## Current island survey

Run `node tools/forest-survey.mjs` on the planted world. Within the survey mask there are 4,840 tree origins and 22,715 understory origins. Off the paths, trees occupy 82.7% of the 8 m cells, understory 82.2% and ground cover 90.9%. Each measure counts cells containing roots. A crown can overhang the next cell. The survey includes 114,285 foliage hinges. Placements and contact geometry come from the same seed on both profiles.

| Plant | Scale, attachment and density in the model |
| --- | --- |
| [Pachira](https://www.nparks.gov.sg/florafaunaweb/flora/3/0/3045) | The eastern planting includes 4,400 stems with a median nominal height of 13.4 m. Five or seven leaflets open out from each junction. Fresh shoots fold inward. The longest sprays are shorter, with some overscale groups retained on tall crowns to maintain coverage. |
| [Ramón](https://peim-arbolado.semaqroo.gob.mx/catalogo/oox/) | 43 mature eastern stems, about 18–26 m. Secondary branches follow the bend of the supporting wood, with 33–41 terminal groups. |
| [Strangler fig](https://www.efloras.org/florataxon.aspx?flora_id=1&taxon_id=233500647) | Nine alternating blades per twig, each about 7–15 cm long on a short petiole. The last leaf is still expanding. |
| [Trumpet tree](https://biblioteca.semarnat.gob.mx/janium/Documentos/Ciga/libros2018/CD006090.pdf#page=34) | 20 ridge and creek trees, 2.35–7.7 m. Seven to ten nine-lobed leaves fan out at each tip. Median blade span is 39 cm. |
| [Gumbo limbo](https://www.sev.gob.mx/servicios/publicaciones/colec_veracruzsigloXXI/ArbolesVeracruz100especies.pdf#page=25) | 12 trees, 4.3–7.6 m. Forks emerge at staggered nodes. Mature 20–30 cm leaves have nine leaflets, the shorter new ones seven. |
| [Sea grape](https://www.nparks.gov.sg/florafaunaweb/flora/2/8/2817) | 20 ridge shrubs, 1.1–2.8 m. Round blades extend behind the stalk and are 16% shorter at exposed sites. |
| [Parlor palm](https://www.rhs.org.uk/plants/29185/chamaedorea-elegans/details) | A slender cane up to about 2 m supports six independently hinged fronds around 50–65 cm long. Coconut palms, lilies and orchids retain the dimensions and counts above. |
| [Banana](https://plants.ces.ncsu.edu/plants/musa-acuminata/common-name/banana-plant/) | 31 mats. The 1.4–3.9 m mother stems have 9–10 green blades with uneven shoulders. The hands of each bunch attach along the curved stalk. |
| [Ginger](https://apps.lucidcentral.org/rainforest/pdf/entities/zingiber_zerumbet.pdf) and heliconia | Ginger bears six or nine narrow blades in two ranks, with ten on the rosette form. Seven broader blades open on taller heliconia shoots. |
| [Monstera](https://plants.ces.ncsu.edu/plants/monstera-deliciosa/) and heartleaf climbers | Five to ten blades per Monstera vine. Juvenile blades are smaller than the split adult panels. Heartleaf blades extend away from the vine on free stalks. |
| Taro and [quequeste](https://powo.science.kew.org/taxon/urn%3Alsid%3Aipni.org%3Anames%3A89369-1/general-information) | Seven broad taro blades attach inside the blade. Four to seven arrow-shaped leaves with open basal notches distinguish quequeste. |
| Anthurium, [Goeppertia](https://plants.ces.ncsu.edu/plants/goeppertia-orbifolia/) and ground fern | Retain 8, 9 and 20 independent blades respectively. Their growth curves level out separately so large clumps keep their proportions. |
| [Air plants](https://powo.science.kew.org/taxon/urn%3Alsid%3Aipni.org%3Anames%3A286128-2/general-information) and [Guzmania](https://hortflora.rbg.vic.gov.au/taxon/adae2160-5340-11e7-b82b-005056b0018f) | Thirteen narrow blades emerge from overlapping sheaths on air plants. The tank bromeliad uses 21 wider straps that overlap at the base. |
| [Peperomia](https://powo.science.kew.org/taxon/urn%3Alsid%3Aipni.org%3Anames%3A189588-2/general-information) and resurrection fern | Small alternate leaves at 6–13 nodes on branching runners. Resurrection fern mats carry fronds up to about 30 cm. |
| [Maidenhair](https://www.worldfloraonline.org/taxon/wfo-0001109474) and [spikemoss](https://pza.sanbi.org/selaginella-kraussiana) | Seven open fronds on long bare stems, compared with five creeping shoots within 10 cm of the soil. |
| Cocoplum and [morning glory](https://www.nparks.gov.sg/florafaunaweb/flora/1/4/1431) | Cocoplum has 72 close-set leaves around 4–8 cm long. The runner bears two-lobed blades up to 10 cm long. |
| [Sedge](https://www.efloras.org/florataxon.aspx?flora_id=1&taxon_id=242357682) and grass | Narrow sedge blades stay below 2 cm wide. Grass tufts retain 16–26 finer blades. |

## Original plant survey

The field counts below are from the earlier full planted scene. Counts of meshes differ because the renderer shares geometry across instances and culls groups by cell.

| Plant or layer | What to look for and what changed |
| --- | --- |
| 132 [coconut palms](https://en.wikipedia.org/wiki/Coconut) | A flared stem carries old leaf scars, overlapping bases and occasional three-ridged fruit. The newest fronds stand up. Successively older ribs bow out and down. The exposed lower fronds on selected trees have individually curved pinnae. Other fronds use two folded, twisted cutouts with 90 or 98 pinnae per side before damage, plus weathering, gaps and broken ends. |
| 557 [parlor palms](https://plants.ces.ncsu.edu/plants/chamaedorea-elegans/) | These previously shared the tall palms' dense texture. Two new patterns carry 10 or 13 pairs of wider lance-shaped pinnae with staggered attachments, a thin rachis and a freer tip. Six independently moving fronds per plant. |
| 354 [Pachira](https://plants.ces.ncsu.edu/plants/pachira-aquatica/) trees | Enlarging a small scan also enlarged each compound leaf. Keep its wood and use the 38 terminal groups to guide new shoots, each attached to a real vertex of its wood mesh. Four branching patterns carry palmate groups of five or seven. Sample the original CC0 leaf colour and normal along each midrib. Reorient the normal for the new leaflet direction. Heights and leaf sizes vary, with larger than botanical leaves on some tall trees for distant coverage. |
| [Bananas](https://en.wikipedia.org/wiki/Musa_acuminata) | Keep overlapping generations, rolled central leaves, fibrous sheaths, fruit and the hanging flower. Older blades now split from the margin inward. Two sides of a tear can flutter apart, while the midrib and the contact pivot remain shared. |
| 2,254 shoots and 2,769 seedlings, including [ginger](https://plants.ces.ncsu.edu/plants/zingiber-zerumbet/) forms | Alternate narrow blades in two ranks. Fold about the local tangent on upright shoots. Use finer curves along the trail, a sturdier terminal stem and fewer triangles at pointed tips. Wider woodland shoots carry an offset spiral of leaves. |
| [Taro](https://plants.ces.ncsu.edu/plants/colocasia-esculenta/) and [heartleaf climbers](https://plants.ces.ncsu.edu/plants/philodendron-hederaceum/) | A taro petiole attaches beneath the blade with tissue extending behind it. A climber has two lobes flanking the end of a short petiole. Curved secondaries, fine branching vein networks, rim wear and small water beads share a material with different UV regions. Retain woody lianas, hanging roots and reachable shoots. |
| [Beach morning glory](https://en.wikipedia.org/wiki/Ipomoea_pes-caprae) and sedges | The runner tip now opens into two rounded lobes around a notch. Blades in the 4,879 sedge tufts twist, fold at the keel and arch farther as they age. Fade the narrow rib below pixel scale. |
| 642 ferns, 493 [Anthurium](https://plants.ces.ncsu.edu/plants/anthurium-andraeanum/) and 192 [round-leaved Goeppertia](https://plants.ces.ncsu.edu/plants/goeppertia-orbifolia/) | Retain the detailed Poly Haven scans, their paired colour and normal maps and independent moving blades. Reduce the largest clumps, vary height and spread separately and apply the same transformation to contact samples. |
| 161 [resurrection fern](https://plants.ces.ncsu.edu/plants/pleopeltis-polypodioides/) patches, 101 [air plants](https://en.wikipedia.org/wiki/Tillandsia_bulbosa), 84 [tank bromeliads](https://plants.ces.ncsu.edu/plants/guzmania-lingulata/) and 58 runners | Retain the attached garden's curled lobes, swollen air plant bases, folded rosettes and occasional coloured bracts. Palm attachments follow the actual trunk triangles. See [island planting](ISLAND.md). |
| Forest floor and horizon | Keep the existing maidenhairs, spikemoss, periwinkles, moss, roots, twigs and fallen litter. Fallen broad blades also use the new vein material. The offshore ridges still use small clusters at their projected scale. |

Reference photos above informed shape and scale. Only authored content and the [credited assets](../public/credits.txt) ship with the game.

## From the summit to the beach

This is a humid tropical American lowland forest. The 118 m summit is still in the lowlands. Wind exposure and shallow soil on the crest are an art direction choice. Above 98 m the original trees gradually shorten, with the same change applied to trunk, crown, collision height, attached plants and distant silhouettes. The eastern canopy survey retains 4,443 mature tree positions. Along the low coast, wind-pruned crowns give way to sea grapes on exposed rock and creeping vines behind the sand. The [Tulum National Park management plan](https://www.conanp.gob.mx/programademanejo/PMTulum_2024.pdf#page=31) informed these planting zones.

The 52 additional trees in [tree-sites.js](../src/tree-sites.js) have individual sites, heights and directions toward open ground. Each grows from its own seed, so editing one row leaves the others alone. The sites were selected against the existing trunks, trail, terrain slope and crown coverage. Inspect the fork clearance on bends and keep the central sand fan open.

| Site | Growth habit | Reference |
| --- | --- | --- |
| 12 exposed banks and shoulders | Gumbo limbo has copper-toned bark, low heavy forks, a spreading crown and paired leaflets. Younger shoots carry a warmer flush. | [UF/IFAS, Bursera simaruba](https://edis.ifas.ufl.edu/publication/ST104/pdf) |
| 20 gaps and clearing margins | Trumpet trees carry broad, deeply lobed leaves in groups at the ends of shoots. Long petioles meet the radiating veins inside the blade. Silver-green undersides show when looking up. | [Cecropia peltata](https://en.wikipedia.org/wiki/Cecropia_peltata) |
| 12 sheltered backshore sites and 8 exposed limestone sites | Sea grapes branch low behind the wash. Round leathery leaves show red veins and a bronze flush on new growth. | [Coccoloba uvifera](https://en.wikipedia.org/wiki/Coccoloba_uvifera) |

The [tree generator](../src/ridge-trees.js) samples the rendered terrain triangles under the stem and its lateral roots. The new stems share the mottled fig bark material. Procedural drawings supply the leaf shapes, and scan detail follows the existing UVs. The four texture panels share a single material. The upper panels contain trumpet tree and sea grape leaves, the lower panels two stages of gumbo limbo growth. Mirrored variants keep the attachment fixed while the edges twist in the breeze.

## Editing plants

- `src/vegetation.js` places scans and trunks. `src/palms.js` builds exposed coconut geometry in the existing spatial batches. `src/pachira.js` generates two shared crown meshes once when assets load. It reads the small leaf scan as a layout guide. The original colour and normal maps are generator inputs.
- `src/thicket.js`, `src/understory.js` and `src/musa.js` own the smaller palms, climbing leaves, ground plants and bananas. `src/fronds.js` pairs scan parts and calculates plant contact. Keep the placement random stream stable when adding detail.
- `tools/leaf-plate.mjs` pairs opacity with normal and transmission data. Texture V increases toward the tip. On the coconut plate, the first two 3/8-width panels are complete fronds. The next two 1/16 panels are single pinnae. The last eighth wraps ribs, fruit and leaf bases. Never interpolate a triangle across panels.
- In `src/surfaces.js` the same vertex motion drives the view and the moving shadow pass. Thin leaves admit light from the opposite hemisphere. In `src/light-field.js` unmatched fine silhouettes can reuse the air along neighbouring rays. Contact shadows and occlusion still require a depth match.

The following commands regenerate the base drawings. Run them in a scratch checkout. They overwrite the corresponding finished materials.

```sh
node tools/palm-maps.mjs
node tools/pachira-maps.mjs
node tools/blades.mjs
node tools/ridge-leaves.mjs
node tools/leaf-materials.mjs
```

## Beach sand

Download the 4K-JPG archives for [Ground 057](https://ambientcg.com/view?id=Ground057) and [Ground 060](https://ambientcg.com/view?id=Ground060) from ambientCG ([CC0](https://docs.ambientcg.com/license/)). Keep their names and run `node tools/beach-sand.mjs originals` with `unzip` available after any older terrain bake. The smooth grain and scattered shell scans share a warm white dry palette. The two 1024² colour and relief pairs match the rest of the terrain array. Each colour alpha stores roughness. The normal alpha stores height. The smooth layer keeps fine normal detail and the shell layer takes its slopes from the filtered displacement. Regenerate the [optional indirect light](ARCHITECTURE.md#temporary-gi-comparison) when changing the dry palette.

The [ground shader](../src/ground-shader.js) blends patches across shared triangle corners following [Mikkelsen’s hex tiling](https://jcgt.org/published/0011/03/05/). A corner fixes one scan, crop, turn and scale in world space. Gradients and tangent normals rotate with it. At a large pixel footprint the scans fade to the common mean and leave broad colour variation and the wet line visible. The [inlet](../inlet/landscape.js) uses just the smooth scan with a different crop per corner.

## Megascans

The game loads the prepared assets offline. The [source list](../tools/megascans/scans.json) identifies 30 Quixel Megascans sets by Fab listing ID, archive name and SHA-256. This includes the two former beach layers, `sand` and `dune`. The current bake skips those two. [Credits](../public/credits.txt) link to the active listings. Use the named texture set or FBX ZIP for each one. Only the high-detail material plates within those archives feed the bake. Models, billboard textures and source archives stay out of the build.

| Island material | Registered scan detail |
| --- | --- |
| Coconut, smaller palms and Pachira | Palm Leaves, Tropical Palm and Banana-Leaf Fig follow individual leaflets. The generators record the visible leaflet at overlaps, including bends and snapped tips. Fruit, stems and husks keep their own surfaces. |
| Ramón and exposed ridges | Weeping Fig, Rubber Fig, Swiss Cheese Plant and Banana-Leaf Fig supply surface detail on the existing tree species. |
| Forest floor, climbers and gaps | Taro, Ginger Lily, Arrowhead Plant, Swiss Cheese Plant, Indian Shot, Fern, Bird of Paradise and Jungle Vines. The red spathes and the banana sheath retain their original colour. |
| Banana, sedge, meadow and leaf litter | Banana Leaves, Marram Grass and Dry Leaf Litter. Solid sedges sample the interior of two grass blades so cutout edges cannot puncture the geometry. |
| Trunks | Palm, kapok and banyan bark. Large mapped trees retain their original fork UVs and use the kapok detail layer. |
| Beach, interior and trail | Coral Beach Sand on the shell patches, Forest Path, Soil Clay, Mossy Forest Floor, Soil With Leaf Litter, Forest Floor, Soil Mud and Dry Fallen Leaves. The shader applies wetting at runtime. |
| Exposed stone | Rough Rock contributes fine relief on the shore and ledges. The five mapped rocks retain their native colour and drainage heights. Four also carry fine dry roughness variation. |

The [foliage bake](../tools/megascans/foliage.py) maps each source blade into local length and width coordinates. It rotates the normal and bump gradient together, preserves the island palette and fits dry roughness to each plant. Source opacity limits sampling to live tissue. The bake retains the input drawing’s alpha, including the dew masks. The tree, understory and climbing leaf maps pack tangent XY, dry roughness and transmission in RGBA. The shader reconstructs Z. The grass and litter atlas stores transmission in blue and roughness in alpha. Translucency is a scalar modulation of the existing tissue profile, with colour supplied by the lit leaf. The [leaf measurements](https://link.springer.com/article/10.1186/s13007-023-01004-2) inform the treatment of wax, hairs and ageing tissue. Species matches and exposure adjustments are artistic choices.

The [ground bake](../tools/megascans/ground.py) combines displacement and bump, aligns normal handedness to measured height gradients and restores the local palette. Colour alpha stores roughness and normal alpha stores height. The four strata panels keep separate 16-pixel gutters. Moisture remains dynamic. [Measurements on beach sand](https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0112151) describe the change in visible reflectance with wetting.

Use a checkout with the original atlas commit `30c94d3` available in Git, the locked Node dependencies, Python 3.11 and KTX-Software 4.4.2 (`toktx` and `ktx` on PATH). Download the ZIPs into the ignored `originals/megascans/` directory, retaining their filenames. Palms use freshly drawn, uncompressed bases at 4096² for coconut and 2048² for parlor. Each visible leaflet carries a sample index in its tangent scale. The bake normalizes that tangent before rotating the scan. Other materials read the original plates from Git to avoid compounding WebP compression. If you edit base artwork, review UVs and update the pinned source in `bake.py` to the new base commit.

```sh
python3.11 -m venv .build/scans
.build/scans/bin/pip install -r tools/megascans/requirements.txt
.build/scans/bin/python tools/megascans/bake.py originals/megascans
node tools/pack-foliage.mjs
```

Append material names such as `frond pachira` or `strata` to the Python command for a partial bake. Repack changed mobile colours with `node tools/pack-foliage.mjs frond parlor` or omit names for all five. Use `node --test tests/megascans.test.mjs tests/relief.test.mjs tests/leaf-materials.test.mjs tests/foliage-textures.test.mjs` to check the outputs.

### Close detail and transfer size

The [4K sources](../tools/megascans/scans-4k.json) contain the ZIP filenames, Fab IDs and checksums for the higher-resolution leaves and bark. Download them alongside the original sets. The [detail bake](../tools/megascans/detail.py) uses the original UVs and registers high-frequency scan data to the palette and opacity at `be3ea01`. Both source commits must be available locally. Run these after the original bake and before rebuilding the light fields.

```sh
.build/scans/bin/python tools/megascans/detail.py originals/megascans .build/leaves
.build/scans/bin/python tools/megascans/pack-detail.py .build/leaves
.build/scans/bin/python tools/megascans/pack-detail.py .build/leaves --startup
node tools/pack-foliage.mjs
```

Each atlas keeps its original aspect ratio. Coconut is already 4096². The other 14 plant and three bark pairs have a 4096-pixel long edge up close. The 34 optional files total 80.05 MiB. The atlas holds registered scan patches on the original silhouettes. Individual leaves occupy only part of it. Normal gradients incorporate bump where available. Dry roughness and transmission share the companion map. Bark uses that space for relief.

[The encoder](../tools/megascans/pack-detail.py) selects WebP quality for each texture by comparing 36 native crops against a high-quality encode. It checks colour, normal slopes, finish and alpha separately. Cutout alpha and every startup alpha channel survive WebP encoding exactly. For bark detail only, height and roughness in alpha are rounded within 2/255. Startup files stay unchanged if re-encoding exceeds the error threshold or saves less than 8%.

| Transfer for 18 startup pairs | Before | Current |
| --- | ---: | ---: |
| WebP | 25.89 MiB | 17.44 MiB |
| Five ASTC colours and remaining WebPs | 44.74 MiB | 23.70 MiB |

On supported handhelds outside Full, coconut, banana and epiphyte use ASTC 8×8. Pachira and parlor keep ASTC 4×4 for fine leaflet coverage. Compared with the straight-alpha source mips at threshold 100/255, intersection over union is at least 99.7% at full size and 97% four levels down. This measures cutouts only. Format sizes exclude allocation overhead, other game assets and render targets.

[Plant detail](../src/plant-detail.js) looks up nearby plants before the wind margin is added to the culling bounds. It loads one pair at a time and swaps the two bindings together after upload. Moving away, a failed request or an allocation error leaves the base maps available. The same textures feed the eye, reflections and shadows. No extra shader slots are needed.

A 4096² RGBA8 pair with mips costs about 171 MiB resident even when the download is small. Handhelds reserve **up to** 512 MiB for extra pairs, enough for three square pairs. Desktop has no separate cache cap. Either profile can use `?plantMiB=0` for a base comparison or `?plantMiB=1024` for a larger cache. Inspect `anua.view.plantDetail` for loaded maps, pending work, estimated MiB, failures and memory pressure. These figures do not measure total device memory.

After changes to shape, position or opacity, rebuild **both** sky fields using [the island commands](ISLAND.md) and the [local shelter field](CANOPY.md#rebuilding-the-assets). The light fields are baked offline using Embree. Chrome needs no native installation.

## Repeating the inspection

```sh
npm run check
npm run check:webgpu
W=784 H=474 VIEWS=lee,broad,path,return,walk,crown,strand,strandPalm,parlor,climber,garden,into,flower,bank,arum,cards,fern,sedge,air,grove,cove,east,dawn,dusk,moon node tools/island-check.mjs captures/foliage
```

Use `ARCHIVE` to compare against a saved build. The ordinary static poses use 09:42 at 1.375 seconds. The walk moves a third-person traveler and exercises the contact field. Dawn, dusk and moon use their own local hours. Record device frame times separately. The software renderer tests placement, shader compilation, input and workload.

## Matching cameras against the island surf build

The comparison uses commit `990ea90233`, Chromium WebGL 2 on SwiftShader, 784 × 474, and the camera script above. Triangle totals include every pass submitted for the frame. No phone or laptop timing can be inferred from these counts.

| View | Prior draws | New draws | Prior triangles | New triangles |
| --- | ---: | ---: | ---: | ---: |
| Coconut crown | 103 | 98 | 1,330,866 | 1,346,553 |
| Broadleaf canopy | 185 | 185 | 2,229,809 | 2,311,872 |
| Trail towards the cove | 263 | 263 | 4,675,437 | 4,811,220 |
| Lee beach, facing inland | 291 | 286 | 4,645,928 | 4,743,324 |
| Walk through plants | 217 | 217 | 3,162,238 | 3,286,690 |

The new maps account for most of the 3.24 MB increase in the built directory. The five thicket batches total 636,546 triangles across the island before culling. The two shared Pachira meshes use 608 and 3,648 triangles per instance. The full walk test recorded 506 plant contacts in 1,783 simulation steps. The rendered walk also produced visible contact.

For device checks, run the same in-game walk with **B** from a fresh load, then again after ten minutes, keeping render scale, orientation and power mode unchanged. Record mean and P95 frame times, the renderer and the internal resolution. Check backlit palm tips while turning into the forest and the narrow leaves against the horizon at the other exit.

## December 25 foliage refinement

- **Ground-arrowleaf plates:** The existing arrowleaf scan is not positively identified to species, but its sagittate leaf is consistent with the Xanthosoma-type habit described in the [Flora of Australia (vol. 50)](https://www.dcceew.gov.au/sites/default/files/env/pages/ea399fe6-5ae3-465d-8613-1c10e68a075f/files/flora-australia-50-oceanic-islands-2.pdf#page=469) and [botanical revision](https://adoptabosque.org/wp-content/uploads/2020/09/XanthosomaAraceae.pdf#page=58). The four modeled variants use separate rear lobes and a central midrib, with the original petiole pivot and paired maps. The opaque atlas test preserves all 588,106 visible texels and reduces the submitted UV footprint by 27.4% with the same 48 blade triangles.
- **Sea grape (Coccoloba uvifera):** [Flora of North America](https://efloras.org/florataxon.aspx?flora_id=1&taxon_id=220003077) describes broad, leathery blades and short petioles. The two wind forms now have wider, cambered blades with attached petioles. The near-cove leaf width-to-length range changes from 0.81–0.95 to 1.05–1.23 at the same 16 triangles per leaf, and both atlas orientations pass alpha coverage. Existing tree and crown positions, wood, colliders and leaf anchors are unchanged.
- **Shaded ground pockets:** Twenty-one existing maidenhair ferns and twelve spikemoss tufts were relocated from crowded verges into five sheltered bare-soil pockets. The [Museo Nacional de Costa Rica plant guide](https://www.museocostarica.go.cr/wp-content/uploads/Publicaciones/biodiversidad/guia-plantas-macrohongos-f6.pdf#page=9) and [Kew occurrence/form information](https://powo.science.kew.org/taxon/urn:lsid:ipni.org:names:231988-2) informed the planted banks. The production layout retains 477 maidenhairs, 392 spikemoss tufts, 1,891 fallen leaves, 101,232 floor foliage triangles and the existing 11 m culling range. Five surveyed one-metre pocket counts increased from zero to 4, 8, 8, 5 and 8. No trail/brush collisions or shoreline placements change.

These edits retain the shared cross-device world and all existing texture maps and draw paths. Geometry counts, alpha tests and coverage are not a measurement of phone GPU frame rate. No reference image is shipped.

## Moss on the spring boulders

At `?start=falls`, follow the two shaded shoulders, the broken ledge below the left drop and the recesses above the pool. A [2026 survey at Quebrada Prieta, Puerto Rico](https://doi.org/10.5252/cryptogamie-bryologie2026v47a8) found both mosses used for the base texture at all five sites. Rocks supported the most species and all recorded growth was above water. The survey did not measure the local spray boundary or prescribe a colour for wet leaves.

Run `node tools/falls-moss.mjs` to regenerate `public/assets/falls-moss.webp`. The original 128 mm repeating tile mixes [Taxithelium planum](https://sweetgum.nybg.org/science/projects/saba/monograph-details/?irn=31360) with [Thuidium urceolatum](https://www.worldfloraonline.org/taxon/wfo-0001149843). The first spreads flat sprays of crowded oval leaves. The second branches twice with much smaller leaves on the side shoots. At eight texels per millimetre, the finest leaves contribute mainly to the texture of a shoot. R carries shoot height, G the shape of the mat and B the lighter leaf tips. No photographs are embedded.

`src/falls-moss.js` and `src/surfaces.js` project this tile across the stone faces and read a broader pattern for the colony margins. The long-term runoff survey, crevices, slope, canopy shelter and height above still water control establishment. The marked spray zone and scour thresholds are estimates for these rocks. [Moisture inside the material and water on its surface](https://graphics.ucsd.edu/~henrik/papers/rendering_wet_materials/) have separate effects. Live spray, rain and runoff deepen the green while the wet tips interrupt the reflecting film. The relief affects light only and leaves climbing contacts and flow geometry unchanged.

The broader lobes extend farther down the face than across it. A [layered surface gradient](https://jcgt.org/published/0009/03/04/) uses those same reads for mound and shoot relief, so a colony still catches light across its flanks from the far bank. Wet leaves admit less light into the turf than curled dry ones. This is a shading approximation inspired by [measurements on a different moss](https://doi.org/10.1016/j.flora.2007.05.002), not measured attenuation for these species. Neither effect adds a texture lookup.

Run `node tools/moss-roots.mjs` after changing the moss tile, grit map, light probes, spring blocks or adjacent ground. It samples the rock triangles by area and estimates the mat mask with filtered tiles, canopy probes and approximate surface grain. It rejects buried sites, checks clearance along the normal and spaces neighbours across triangle boundaries. The seeded output in `public/assets/moss-roots.bin` stores 12 bytes per root.

The 3D habits have different silhouettes. *Taxithelium planum* creeps along sheltered ledges in forked, flattened fans. *Philonotis uncinata* forms ascending tufts with spiral leaves on damp risers. [A specimen in Limón](https://www.gbif.org/occurrence/6561663282) supports the regional choice; the [waterfall habitat observation](https://www.scielo.sa.cr/j/rbt/a/zsQBpGHG6v4kmCsnXwL84PG/?lang=en) comes from Cocos Island in the Pacific. Short two-ranked fans on lower walls draw on [*Fissidens* recorded on wet limestone](https://www.mobot.org/Manual.Plantas/059035/S059045.html). Height, spacing, mixed patches, leaf grouping and bending are artistic estimates. The finer *Thuidium* pattern remains in the underlying mat.

Within nine metres of the falls, `src/detail-clusters.js` rejects groups outside the view or too small to resolve, then checks individual bounds along frame edges. A minority of mature shoots expand over 2.3–4 internal pixels of projected length so the portrait approach shows relief. Smaller shoots expand over 5–9 pixels, with individual folded leaves over 12–18 pixels. The tiny two-ranked fans use 3–5 and 7–10 pixels respectively. All habits share two opaque instanced draws that receive shadows and write depth. Like other reactive detail they stay out of the static lighting bake and collision mesh. Mirrors, distant views and missing data use the textured mat. Keeping whole shoots addresses the [difficulty of simplifying disconnected foliage](https://dev.epicgames.com/documentation/unreal-engine/working-with-naniteenabled-content).
