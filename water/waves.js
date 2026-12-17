import { change } from './shading.js'

// A periodic 4 m patch of short wind waves on the island's GPU queue.
// Phase speeds follow the deep-water gravity-capillary dispersion relation.
const size = 128
const spectrum = [
  [5, 4, 0.011],
  [2, 9, 0.014],
  [-3, 11, 0.012],
  [9, 8, 0.009],
  [7, 16, 0.01],
  [13, 15, 0.007],
  [-9, 18, 0.008],
  [4, 23, 0.006],
  [-2, 29, 0.005],
  [19, 24, 0.004],
  [8, 37, 0.003],
]
function waves() {
  return spectrum
    .map(([x, z, a], i) => {
      const n = Math.hypot(x, z),
        k = (2 * Math.PI * n) / 4
      const omega = Math.sqrt(9.81 * k + 0.000074 * k ** 3)
      const vec = (x, y) => 'vec2f(' + x.toFixed(8) + ',' + y.toFixed(8) + ')'
      return (
        'slope += ' +
        vec((x * a) / n, (z * a) / n) +
        ' * cos(dot(p, ' +
        vec(x * 2 * Math.PI, z * 2 * Math.PI) +
        ') - ' +
        omega.toFixed(7) +
        ' * t + ' +
        (i * 2.395).toFixed(4) +
        ');'
      )
    })
    .join('\n')
}

export function windWaves(renderer, enabled) {
  const gpu = renderer.wind(size, waves())
  const map = { value: gpu.texture }
  let last = -1,
    count = 0
  return {
    install(normals) {
      // Fold the result into the existing resolved displacement map.
      // This extra sampler belongs only to the gradient pass.
      Object.assign(normals.uniforms, { windMap: map, studyOn: enabled })
      normals.fragmentShader =
        'uniform sampler2D windMap; uniform bool studyOn; uniform vec2 rippleOrigin;\n' +
        change(
          normals.fragmentShader,
          'float focus=max(',
          `
          if(studyOn && !nearField){
            vec2 patchPoint = rippleOrigin + gl_FragCoord.xy/density;
            vec2 capillary=(textureLod(windMap,patchPoint*.25,0.).rg-.5)/6.;
            // Wind dies away under the canopy.
            slope+=capillary*(1.-.91*smoothstep(-1.,5.,patchPoint.y));
          }
          float focus=max(`,
        )
    },
    backend: 'WebGPU',
    update(time) {
      if (!enabled.value) return
      const frame = Math.floor(time * 30)
      if (frame === last) return
      last = frame
      gpu.update(frame / 30)
      count++
    },
    get dispatches() {
      return count
    },
    dispose() {
      gpu.dispose()
    },
  }
}
