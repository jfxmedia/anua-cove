// Only the private benchmark documents use this bootstrap. A canvas
// returns the same WebGL context to Three.js when the game initializes.
import { isArc } from './measure.js'
const entry = document.getElementById('arc-entry')
try {
  const canvas = document.getElementById('scene')
  const gl = canvas.getContext('webgl2', {
    alpha: false,
    antialias: false,
    powerPreference: 'low-power',
  })
  if (!gl) throw Error('WebGL 2 is unavailable. Check Chrome hardware acceleration.')
  const ext = gl.getExtension('WEBGL_debug_renderer_info')
  const driver = gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER)
  entry.dataset.driver = driver
  if (!isArc(driver)) throw Error('Intel Arc was not confirmed. Check the Windows graphics preference.')
  await import(new URL(entry.dataset.game, document.baseURI).href)
} catch (error) {
  entry.dataset.error = error.message
}
