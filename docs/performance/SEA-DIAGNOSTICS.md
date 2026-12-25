# Sea shader diagnostic comparisons

These local profiling variants deliberately remove work and degrade water appearance; they are **not** graphics presets, recommendations to ship lower fidelity, or independent function timers. Measure their marginal impact on the existing composite raster pass before choosing visual-preserving optimizations. They never modify water simulation, vertex wave displacement, geometry, depth/discard and hull tests, shadow/caustic/mirror settings, or the default shaders.

Open the browser in handheld mode with `?verify&msaa=1&upscale=spatial&seaProfile=full` for a labeled full-quality control; change only the final value to compare:

| Mode | Removed fragment work |
| --- | --- |
| `full` | None (same full shader, no diagnostic catalog download) |
| `foam-tail` | Surface film, dome/cavity highlights, relief and pockets after the existing clear-water early-out; keep the optical core and bed crossing |
| `foam-caps` | Near-film dome/cavity/sheens and second cap scale only; leave the broad transported foam and mean opacity |
| `bed-light` | Depth-aware seabed light-field reconstruction; retain the decoded original bed texel and optical attenuation |
| `gradient` | Fragment water-gradient resampling; preserve the interpolated vertex gradient, local wake, wind and chop fields |

Select the same **fixed render scale (start at 67%)**, Balanced effects, Adaptive reflections, sample count, water layers and time for every reload. `verify` deliberately does not read or write saved graphics settings; set them anew in the menu. The diagnostic flags are ignored on desktop, /pc/, ordinary links and standalone file launch. A missing diagnostic shader library fails visibly, rather than silently reporting an unmodified control.

The diagnostic catalogue is an independently hashed optional asset, checked against its base catalogue and module count. Only active ablations fetch it. Existing full shaders and their resource limits are unchanged. The local report copies the selected mode, not private upload data.

Use matched repeated B beach reports, first and last `full`, then alternate one mode at a time. Aim for at least 30 completed GPU samples per setting, repeat cold and after ten minutes, include moving water/foliage/rocks, and preserve the physical render/effect sizes. Compare paired sea raster times and breaker-active counts. Raster includes all water-scene draws, not just the ocean fragment; don't split tile render passes just to time a function. Timestamp deltas are implementation-defined, Chrome normally quantizes to 0.1 ms, and modifying shader work can change register liveness, occupancy and branch execution. Deltas are non-additive, not exact isolated function costs. Only the physical S26 comparison supports device performance conclusions.

Primary references: [Android shader performance](https://developer.android.com/agi/frame-trace/shader-performance), [Android expensive render passes and tile traffic](https://developer.android.com/agi/frame-trace/renderpasses), [WebGPU timestamp queries](https://gpuweb.github.io/gpuweb/#timestamp-query), [Chrome WebGPU developer features](https://developer.chrome.com/docs/web-platform/webgpu/developer-features).
