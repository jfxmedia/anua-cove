// Build-time port of the island's material variants. Only WGSL, bindings
// and vertex layouts are shipped. Neither compiler runs on the player's GPU.
import glslang from '@webgpu/glslang'
import { translate } from 'naga-wasm'
import { ShaderChunk } from 'three'
import { isSeaProfileVariant } from '../src/sea-profile.js'

const compiler = glslang()

// Resolve the small defined(NAME) grammar used by the island before
// assigning attribute locations. Nested #ifdefs choose different inputs.
function select(source, flags) {
  const has = (name) => Object.hasOwn(flags, name)
  function truth(condition) {
    let s = condition.replace(/defined\((\w+)\)/g, (_, n) => (has(n) ? '1' : '0')).replace(/\s/g, '')
    const flat = (t) => {
      if (!/^!?[01](?:(&&|\|\|)!?[01])*$/.test(t)) throw Error('Unsupported expression ' + t)
      return t.split('||').some((a) => a.split('&&').every((v) => v === '1' || v === '!0'))
    }
    while (/\([^()]+\)/.test(s)) s = s.replace(/\(([^()]+)\)/g, (_, v) => (flat(v) ? '1' : '0'))
    return flat(s)
  }
  const stack = []
  let show = true
  const lines = source
    .replace(/#include <(\w+)>/g, (_, name) => ShaderChunk[name])
    .replace(/\/\/[^\n]*/g, '')
    .split('\n')
  return lines
    .filter((line) => {
      const d = line.trim()
      if (!d.startsWith('#')) return show
      const [, op, term] = d.match(/^#(\w+)\s*(.*)$/)
      if (op === 'endif') show = stack.pop().outer
      else if (op === 'else' || op === 'elif') {
        const s = stack.at(-1)
        show = s.outer && !s.taken && (op === 'else' || truth(term))
        s.taken ||= show
      } else if (['if', 'ifdef', 'ifndef'].includes(op)) {
        const outer = show
        show = outer && (op === 'if' ? truth(term) : op === 'ifdef' ? has(term) : !has(term))
        stack.push({ outer, taken: show })
      } else throw Error('Unknown shader directive ' + d)
      return false
    })
    .join('\n')
    .replace(/\b(highp|lowp|mediump)\s+/g, '')
}

const builtin = {
  modelMatrix: 'mat4',
  viewMatrix: 'mat4',
  projectionMatrix: 'mat4',
  cameraPosition: 'vec3',
}

function split(name, type) {
  return (
    (type === 'sampler2DShadow' ? 'texture2D' : type.replace('sampler', 'texture')) +
    ' img_' +
    name +
    ', ' +
    (type === 'sampler2DShadow' ? 'samplerShadow' : 'sampler') +
    ' smp_' +
    name
  )
}

// Vulkan GLSL, like WGSL, has separate sampler and texture objects.
// Carry both through the cove's helpers which accept texture parameters.
function separate(body, images) {
  const parameters = new Map()
  // Naga infers a depth resource from a global comparison. Keep both
  // static and moving PCF taps explicit through the SPIR-V boundary.
  const maps = ['shadowTex', 'movingTex']
  body = body
    .replace(/float contactFilter\(sampler2DShadow map,vec3 point\)\{([^}]+)\}/, (_, code) =>
      maps
        .map((id) => 'float filter_' + id + '(vec3 point){' + code.replace(/\bmap\b/g, id) + '}')
        .join('\n'),
    )
    .replace(/contactFilter\((shadowTex|movingTex),/g, 'filter_$1(')
  body = body.replace(/\b(\w+)\(\s*(sampler\w+)\s+(\w+)\s*,/g, (_, fn, type, name) => {
    parameters.set(name, type)
    return fn + '(' + split(name, type) + ','
  })
  body = body.replace(
    /\b(shoreRead|coastReflection|contactFilter|smoothFilm|biomeTex)\(\s*(\w+)\s*,/g,
    (_, fn, id) => fn + '(img_' + id + ',smp_' + id + ',',
  )
  return body.replace(
    /\b(texture2D|texture|textureLod|textureGrad|textureGather|textureSize|texelFetch)\(\s*(\w+)\s*,/g,
    (_, fn, id) => {
      const type = parameters.get(id) || images.get(id)
      if (!type) throw Error('Missing sampler ' + id)
      return (fn === 'texture2D' ? 'texture' : fn) + '(' + type + '(img_' + id + ',smp_' + id + '),'
    },
  )
}

export function compile(program, debug = () => {}) {
  const { vert, frag } = program
  const defines = { ...program.defines, ANUA_WEBGPU: 1 }
  const daylightVariant = frag.includes('#ifdef SEA_PROFILE_FOAM_TAIL') && !isSeaProfileVariant(defines)
  if (daylightVariant) defines.SEA_DAYLIGHT = 1
  const varyings = new Map(),
    images = new Map(),
    fields = new Map(),
    inputs = new Map()
  const uses = (body, n) => new RegExp('\\b' + n + '\\b').test(body)
  const points = !!defines.POINT_QUAD
  let v = select(vert, defines),
    f = select(frag, defines)
  if (points) {
    // Each point instance starts a fresh strip. Corners 0,1,2,3 form
    // the same triangles (0,1,2) and (2,1,3) with four vertex calls.
    v = 'varying vec2 pointUV;float pointSize;\n' + v.replaceAll('gl_PointSize', 'pointSize')
    f = 'varying vec2 pointUV;\n' + f.replaceAll('gl_PointCoord', 'pointUV')
  }
  const parse = (body) =>
    body.replace(/\b(uniform|attribute|varying)\s+(\w+)\s+([^;]+);/g, (_, kind, type, names) => {
      for (const name of names.split(',').map((n) => n.trim())) {
        const map =
          kind === 'attribute'
            ? inputs
            : kind === 'varying'
              ? varyings
              : type.startsWith('sampler')
                ? images
                : fields
        if (map.has(name) && map.get(name) !== type) throw Error('Inconsistent field ' + name)
        map.set(name, type)
      }
      return ''
    })
  v = parse(v)
  f = parse(f)
  for (const [name, type] of Object.entries(builtin)) if (uses(v + f, name)) fields.set(name, type)
  for (const [name, type] of Object.entries({
    position: 'vec3',
    normal: 'vec3',
    uv: 'vec2',
    skinIndex: 'vec4',
    skinWeight: 'vec4',
    instanceColor: 'vec3',
  }))
    if (uses(v, name)) inputs.set(name, type)
  const matrix = uses(v, 'instanceMatrix')
  if (matrix) for (let j = 0; j < 4; j++) inputs.set('column' + j, 'vec4')
  const attributes = [...inputs.keys()]
  const literals = Object.entries(defines)
    .map(([k, value]) => '#define ' + k + ' ' + value + '\n')
    .join('')
  // The camera and mirror already have different sample counts. Specialize
  // their existing pipelines so solid camera materials can lose the clip
  // discard. Never fold actual leaf cutouts or the moving waterline.
  const mirrorVariant = fields.get('reflected') === 'bool' && uses(f, 'reflected') && !uses(v, 'reflected')
  if (mirrorVariant) fields.delete('reflected')
  // The sea and wavelet materials share one immutable URL choice. Keep
  // the diagnostic programs on their original uniform layouts.
  const adaptiveVariant = fields.get('adaptiveWater') === 'bool' && !isSeaProfileVariant(defines) &&
    uses(f, 'adaptiveWater') && !uses(v, 'adaptiveWater')
  if (adaptiveVariant) fields.delete('adaptiveWater')
  const uniforms = []
  let slots = 1,
    globals = '',
    read = ''
  for (const [field, type] of fields) {
    const [, name, n] = field.match(/^(\w+)(?:\[(\d+)\])?$/)
    const count = Number(n) || 1
    uniforms.push({ name, slot: slots, count })
    globals += type + ' ' + field + ';\n'
    for (let j = 0; j < count; j++) {
      const item = n ? name + '[' + j + ']' : name
      const s = 'frame.slots[' + slots + ']'
      const expr =
        type === 'mat4'
          ? 'mat4(' + [0, 1, 2, 3].map((i) => 'frame.slots[' + (slots + i) + ']').join(',') + ')'
          : type === 'vec4'
            ? s
            : type === 'vec3'
              ? s + '.xyz'
              : type === 'vec2'
                ? s + '.xy'
                : type === 'ivec2'
                  ? 'ivec2(' + s + '.xy)'
                  : type === 'bool'
                    ? s + '.x!=0.'
                    : type === 'int'
                      ? 'int(' + s + '.x)'
                      : s + '.x'
      read += item + '=' + expr + ';\n'
      slots += type === 'mat4' ? 4 : 1
    }
  }
  const textures = [...images].map(([name, type], i) => ({
    name,
    type,
    binding: 2 * i + 1,
    visibility: 0,
    samplerVisibility: 0,
  }))
  function stage(body, vertex) {
    let header =
      '#version 450\n' +
      literals +
      'layout(std140,set=0,binding=0) uniform Parameters { vec4 slots[' +
      slots +
      ']; } frame;\n' +
      globals
    for (const { name, type, binding } of textures) {
      const [image, sampler] = split(name, type).split(', ')
      header +=
        'layout(set=0,binding=' +
        binding +
        ') uniform ' +
        image +
        ';\nlayout(set=0,binding=' +
        (binding + 1) +
        ') uniform ' +
        sampler +
        ';\n'
    }
    let enter = '',
      exit = ''
    if (vertex) {
      // Keep offscreen y=0 at the southern edge of each survey. Naga
      // flips Y on SPIR-V import. Undo that only for final presentation.
      header += 'out gl_PerVertex { vec4 gl_Position; };\n'
      for (const [loc, name] of attributes.entries())
        header += 'layout(location=' + loc + ') in ' + inputs.get(name) + ' ' + name + ';\n'
      if (matrix) {
        header += 'mat4 instanceMatrix;\n'
        enter += 'instanceMatrix=mat4(column0,column1,column2,column3);\n'
      }
      if (points)
        exit +=
          'pointUV=vec2(gl_VertexIndex&1,gl_VertexIndex>>1);gl_Position.xy+=(pointUV*2.-1.)*vec2(1.,-1.)*pointSize*gl_Position.w/frame.slots[0].xy;\n'
      exit += 'gl_Position.y*=frame.slots[0].z;gl_Position.z=(gl_Position.z+gl_Position.w)*.5;'
    } else {
      if (mirrorVariant) {
        // Use a private variable for negation. The SPIR-V reader accepts
        // OpSpecConstant but cannot import OpSpecConstantOp for !mirrorPass.
        header += 'layout(constant_id=0) const bool mirrorPass=false; bool reflected;\n'
        enter += 'reflected=mirrorPass;\n'
      }
      if (daylightVariant) {
        // The vertex stage and the generic pipeline read the original uniforms.
        // Only the optional fragment pipeline can fold these constant branches.
        header += 'layout(constant_id=1) const bool daylightSea=false;\n'
        enter += `if(daylightSea){
          phoneEffects=true; reducedEffects=true;
          showSurface=true; showMesh=false; particleEffects=false;
          darkness=0.; plankton=0.;
        }\n`
      }
      if (adaptiveVariant) header += 'layout(constant_id=2) const bool adaptiveWater=false;\n'
      header += 'layout(location=0) out vec4 outColor;\n'
      body = body.replaceAll('gl_FragColor', 'outColor')
    }
    let location = 0
    for (const [name, type] of varyings) {
      if (uses(f, name))
        header +=
          'layout(location=' + location++ + ') ' + (vertex ? 'out ' : 'in ') + type + ' ' + name + ';\n'
      else if (vertex) header += type + ' ' + name + ';\n'
    }
    body = separate(body, images).replace(/\bvoid\s+main\s*\(/, 'void islandMain(')
    // Both sea images use the same repeat + trilinear filter. WebGPU can
    // expose more texture views than samplers, so share that binding.
    if (images.has('chopMap') && images.has('foamMap'))
      body = body.replace(/\bsmp_chopMap\b/g, 'smp_foamMap')
    const glsl = header + body + '\nvoid main(){\n' + read + enter + 'islandMain();\n' + exit + '\n}'
    const type = vertex ? 'vertex' : 'fragment'
    debug(type, glsl)
    const spv = compiler.compileGLSL(glsl, type, true)
    let code = translate({ from: 'spirv', to: 'wgsl', source: spv })
    // Leaf cutouts and fully shadowed receivers can take different paths
    // within a quad. Both depth maps have one mip. Explicit level zero
    // keeps the bilinear comparisons defined without implicit derivatives.
    if (defines.FOLIAGE)
      code = code.replace(/\btextureSampleCompare\((img_(?:shadowTex|movingTex),)/g, 'textureSampleCompareLevel($1')
    // Keep only referenced bindings. Uniform names are retained by glslang.
    for (const t of textures) {
      // textureLoad and textureDimensions don't need a sampler either.
      for (const [prefix, key, binding] of [
        ['img_', 'visibility', t.binding],
        ['smp_', 'samplerVisibility', t.binding + 1],
      ]) {
        const refs = code.match(new RegExp('\\b' + prefix + t.name + '\\b', 'g'))
        if (refs?.length > 1) {
          t[key] |= vertex ? 1 : 2
          continue
        }
        code = code.replace(
          new RegExp('@group\\(0\\) @binding\\(' + binding + '\\)\\s*var [^;]+;', 'g'),
          '',
        )
      }
    }
    if (!vertex) code = 'diagnostic(off, derivative_uniformity);\n' + code
    debug(type + '-wgsl', code)
    return code
  }
  const vertex = stage(v, true),
    fragment = stage(f, false)
  for (const t of textures)
    if (t.samplerVisibility & ~t.visibility) throw Error('Sampler without image for ' + t.name)
  return {
    vertex,
    fragment,
    mirrorVariant: mirrorVariant || undefined,
    daylightVariant: daylightVariant || undefined,
    adaptiveVariant: adaptiveVariant || undefined,
    slots,
    attributes,
    uniforms,
    textures: textures.filter((t) => t.visibility),
  }
}
