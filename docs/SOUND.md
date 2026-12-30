# Sound at Anua Cove

Sound starts on a click, tap or key after the cove is ready. Chrome may wait for a finger to lift. On a cold load the first sounds fade in as the files arrive. Open **Cove settings → Sound** to adjust the slider or tap the speaker. Muting retains the previous volume. The choice stays in local storage if available. Changing tabs suspends playback, clears pending splashes and rebuilds the mix from the current scene on return. The game continues if a sound is unavailable.

## What drives the mix

- Seven four-metre sections read the same moving water, foam, breaking activity, convergence and recent rock contact used in the picture. The acoustic centre of each event moves with the energized cells. Separate thresholds for starting and rearming prevent lingering foam from replaying a wave. The outgoing sheet controls two broad, shifting bands of hiss. Loaded runoff outlets can drip after they emerge.
- Four creek voices cover the mouth and bends. Local speed and shear drive the lower channel, where reversed flow quiets the outlet. Inland, one voice follows the nearby bends, blending the current at roughly one-metre intervals. A second voice combines the lower bend and the waterfall's landing. Each position has its own distance and obstruction checks, so the louder source has more influence on stereo placement. The player's wake follows the strength of the existing eight-metre interaction field.
- Steps use the foot position, actual water height, terrain pigments, wetness, foot side and landing force. A wet step fires two existing game callbacks. The footfall owns the sound. The water impact still produces ripples. The two marks of a jump landing share one attack.
- The thrown stone sounds at contact. Its level, delayed second splash and smaller returns follow the same entry energy and cavity timing as the rendered effect. The bubble buffers use damped oscillations based on estimated air pocket sizes.
- The player anchors stereo position in both views. World sounds pan as the view turns. Intervening rock and wood colliders reduce high frequencies. Camera immersion blends a filtered surface mix with slower underwater wash and local bubbles. Separate crossing thresholds avoid chatter between waves.
- The five grackles produce individual synthesized contact and alarm calls. The mix locates each note at its source and taps the existing splash bank for a bathing stroke. Muting sound leaves social responses intact. The two ambient canopy loops are independent.
- Wind follows one of the vegetation phases. The island clock fades two canopy bird sources at dusk and back around dawn. The vegetation and birds are illustrative field recordings from several regions. The submerged layer is a designed approximation. Local Caribbean wildlife, nocturnal insects and hydrophone recordings would improve geographic detail.

## Cost and failure behaviour

Audio uses one live Web Audio context. Six local mono Vorbis files total approximately 1.23 MB. Decoding at the source's 24 kHz keeps PCM storage near 17.9 MiB. The game decodes one bank at a time and skips unavailable recordings. The sounds share buffers. The mixer pans with stereo nodes, fades nearly inaudible loops, and resumes them at the current phase. Environmental updates run at most once every 59 ms. Interactions run directly from the physics callback. No audio code reads GPU textures or uses the microphone, an external service or a performance report.

The mixer allows up to 14 loops and 14 short-lived sounds, budgeting 24 combined voices as events arrive. When crowded, close player actions take priority over distant accents. An output shaper allows headroom for overlapping transients. The game exposes local counters under `anua.audio` only in the existing verification mode.

## Check it

Run `npm run check` first. With Chromium installed, run these from the checkout. Captures stay in the ignored captures/sound directory.

```sh
node tools/sound-check.mjs
TOUCH=1 node tools/sound-check.mjs
MISSING=1 node tools/sound-check.mjs
node tools/standalone.mjs
STANDALONE=1 node tools/sound-check.mjs
node tools/sound-render.mjs
```

The browser check measures the final digital mix and tests input, mute, a stone in each water body, camera immersion, a simulated visibility transition and reset. The touch option adds simultaneous move and look. The portable test supplies the HTML to a browser with all external fetches intercepted. The renderer feeds the production mixer the real player and water simulation at 20 Hz with the graphics loop stopped. Its scan time includes issuing audio controls and excludes physics, graphics and device playback. It writes stereo 48 kHz float captures. For example, use `ffmpeg -f f32le -ar 48000 -ac 2 -i captures/sound/walk.f32 walk.wav`.

On each target device, compare the same coast walk with mute on and off from cold and again after ten minutes. Match GPU, resolution and camera. Check frame time and P95, pan direction on turning, surf timing, missed contacts, clicks at loop seams, tab switching and Bluetooth latency. An offline render cannot establish device FPS or perceived sound quality.

## Regenerating audio

The game and CI use the checked-in files. Only asset preparation needs Python 3, NumPy, SciPy and FFmpeg with libvorbis. The [credits](../public/credits.txt) link the eight CC0 source pages. Place the following original files in one directory outside the repository. Unpack the footstep and water splash archives first.

| Content | Original files |
| --- | --- |
| jasinski and transitking | Four wave FLACs from each page, retaining their original names |
| Fantozzi | Fantozzi-SandL1.flac through L3 and the matching right steps |
| rubberduck and Thimras | splash_01.ogg through splash_15.ogg and cannon_miss.ogg |
| RandomMind | VistulaShort.mp3 |
| Thimras | park_ambience_river.wav and park_ambience_wind.wav |
| isaiah658 | birds-isaiah658.ogg |

Run `python3 tools/sound-bank.py /path/to/recordings` at the repository root. The baker downmixes excerpts, filters and levels them, crossfades the ambient loop seams, and inserts 50 ms guards between transient sounds. Commit the six public/assets/cove-*.ogg files together with src/sound-clips.js. Ogg stream identifiers can vary between encodes. Test the sound and frame offsets after each edit.
