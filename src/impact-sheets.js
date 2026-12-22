import * as T from 'three'
import { seaDefines, seaMapsGLSL } from './material-arrays.js'
import { first } from './atmosphere.js'
import { changedItems } from './dynamic-attributes.js'
import { sheetReliefGLSL } from './foam-relief.js'
import { fanStrips } from './rock-sheets.js'
import { cornerGLSL, meshGLSL } from './water-layers.js'

// Each strip joins two 15-point ribs. The pressure solver shares the
// material and draws its own mesh for opposing currents.
const rows = 15

export function impactSheets(scene, params, sheets) {
  const geometry = new T.BufferGeometry()
  const pos = new T.BufferAttribute(new Float32Array(fanStrips * rows * 6), 3)
  const film = new T.BufferAttribute(new Float32Array(fanStrips * rows * 6), 3)
  geometry.setAttribute('position', pos.setUsage(T.DynamicDrawUsage))
  geometry.setAttribute('film', film.setUsage(T.DynamicDrawUsage))
  const indices = []
  for (let j = 0; j < fanStrips; j++)
    for (let k = 0; k < rows - 1; k++) {
      const i = j * 2 * rows + k
      indices.push(i, i + rows, i + 1, i + 1, i + rows, i + rows + 1)
    }
  geometry.setIndex(indices)
  const material = new T.ShaderMaterial({
    defines: seaDefines(params),
    uniforms: params,
    transparent: true,
    side: T.DoubleSide,
    depthWrite: true,
    vertexShader: cornerGLSL + `
      attribute vec3 film;
      varying vec3 point, sheet;
      void main(){
        point=position;
        corner=cornerLabel(gl_VertexIndex,film.z>9.?16:${rows});
        sheet=film;
        gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);
      }`,
    fragmentShader:
      meshGLSL + first +
      seaMapsGLSL +
      sheetReliefGLSL +
      `
      uniform sampler2D depth;
      uniform float foamAmount;
      uniform vec2 size;
      varying vec3 point, sheet;
      void main(){
        float ink=meshLine();
        if(gl_FragCoord.z>texture2D(depth,gl_FragCoord.xy/size).r)discard;
        if(!showSurface){
          gl_FragColor=wireOnly(ink);
          return;
        }
        // The third coordinate spans the width of the rock fan or
        // the meeting. Carry the holes with the stretching film.
        vec2 uv=.87*point.xz+vec2(.18*sheet.z,.23*sheet.x+.43*point.y-.28*t);
        bool meeting=sheet.z>9.;
        bool web=sheet.z>5.;
        // Material coordinates stretch between the rim particles. Use
        // the bubble channel to open holes behind the aerated edge.
        if(web)uv=vec2(1.45*sheet.z,.34*sheet.x)+.39*point.xz+vec2(.035,-.13)*t;
        if(meeting)uv=vec2(.5*(sheet.z-10.),.24*sheet.x)+.72*point.xz;
        vec3 pores=foamAt(uv).rgb;
        vec3 n=normalize(cross(dFdx(point),dFdy(point)));
        n=normalize(n+.27*(pores-.5));
        float rim=smoothstep(.33,.9,sheet.x);
        float airFill,alpha;
        if(meeting){
          // APIC has already folded and torn this skin. Leave its clear
          // shoulders visible as the collision fills the rim with air.
          float film=smoothstep(.18,.67,pores.b+.5*pores.g+.28*rim);
          airFill=.06+.27*film+.64*rim;
          alpha=sheet.y*(.7+.48*film+.32*rim);
        }else if(web){
          float lace=smoothstep(.22,.57,pores.g+.32*pores.b+.17*rim);
          float fizz=smoothstep(.42,.76,pores.b+.24*pores.r);
          airFill=.31+.41*lace+.18*rim+.10*fizz;
          alpha=sheet.y*(.14+.87*lace+.54*rim+.17*fizz)*smoothstep(.0,.15,sheet.x);
        }else{
          float beads=smoothstep(.18,.62,pores.g+.21*pores.b);
          airFill=.63+.23*beads+.14*rim;
          alpha=sheet.y*smoothstep(.0,.21,sheet.x)*(.16*(1.-rim)+1.23*beads);
        }
        airFill*=sat(foamAmount);
        vec3 caps=sheetRelief(point,uv,sat(airFill),alpha>=.015);
        airFill*=caps.x;
        if(alpha<.015)discard;
        vec3 eye=normalize(cameraPosition-point);
        float lit=visibility(point,vec3(0.,1.,0.));
        float through=pow(max(0.,dot(-eye,sun)),3.);
        float flash=pow(max(0.,dot(reflect(-eye,n),sun)),88.);
        vec3 body=vec3(.19,.64,.61)*(ambient+direct*lit*(.37+.8*through));
        vec3 airLight=(ambient+direct*lit*(.44+.4*abs(n.y)))*(.69+.48*pores.g);
        airLight=airLight*caps.y+direct*lit*caps.z;
        if(meeting){
          // The underside is shaded by the lifted rim. Keep a broken
          // sunlit edge where the folded surface turns toward the light.
          float exposed=sat(abs(dot(n,sun))+.12*pores.b);
          body*=vec3(.78,.76,.69)*(.66+.48*exposed);
          airLight*=.72+.42*exposed+.2*rim;
        }
        vec3 color=mix(body,airLight,airFill)+direct*lit*flash*(1.28-.8*airFill);
        float opacity=.51+.39*airFill;
        gl_FragColor=vec4(meshTint(storeLight(color),ink),sat(alpha*(opacity+(meeting?.17:0.))));
      }`,
  })
  material.forceSinglePass = true
  const mesh = new T.Mesh(geometry, material)
  mesh.name = 'Impact sheets'
  mesh.frustumCulled = false
  mesh.renderOrder = 1
  scene.add(mesh)
  let count
  function reset() {
    count = 0
    mesh.visible = false
    geometry.setDrawRange(0, 0)
  }
  reset()
  function step() {
    count = sheets.write(pos, film, rows)
    mesh.visible = count > 0
    geometry.setDrawRange(0, count * (rows - 1) * 6)
    changedItems(pos, count * 2 * rows)
    changedItems(film, count * 2 * rows)
  }
  return {
    mesh,
    material,
    step,
    reset,
    get count() {
      return count
    },
  }
}
