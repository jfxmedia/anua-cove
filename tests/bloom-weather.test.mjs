import assert from 'node:assert/strict'
import test from 'node:test'
import { Camera, Texture, Vector4 } from 'three'
import { bloomGains, exposure } from '../src/exposure.js'
import { leafLoad, groundLoad, showerAt, replayWeather } from '../src/rain-cycle.js'

test('post-rain lens scatter follows the shared wet reservoirs and dries', () => {
  replayWeather()
  const state = t => new Vector4(showerAt(t), leafLoad(t), groundLoad(t), 0)
  const clear = new Vector4()
  const dry = bloomGains(state(220), clear, 0)
  const post = bloomGains(state(340), clear, 0)
  assert.equal(state(340).x, 0)
  assert.ok(state(340).y > 0 && state(340).z > 0)
  assert.ok(post.x > dry.x && post.y > dry.y)
  assert.deepEqual(bloomGains(state(520), clear, 0).toArray(), dry.toArray())
  const dark = bloomGains(state(340), clear, 1)
  assert.ok(dark.x < post.x && dark.y < post.y)
  const fog = bloomGains(state(340), new Vector4(.5, .8, .4, .5), 0)
  assert.ok(fog.y > post.y)
  for (let t=220; t<480; t+=.5) {
    const a=bloomGains(state(t), clear, 0)
    const b=bloomGains(state(t+.5), clear, 0)
    assert.ok(a.x>=.054 && a.x<=.064 && a.y>=.010 && a.y<=.030)
    assert.ok(a.distanceTo(b)<.002)
  }
})

test('native, reduced spatial and temporal bloom share four targets and current climate', () => {
  for (const compact of [false,true]) for (const spatial of [false,true]) {
    const darkness = {value: 0}
    const rainState = {value: new Vector4()}
    const forestWeather = {value: new Vector4()}
    const pass=exposure(compact,darkness,null,spatial,{rainState,forestWeather})
    const view=new Camera(), reconstructed=new Texture()
    let frames=[]
    const renderer={
      setRenderTarget(target){this.target=target},
      render(scene){frames.push({target:this.target, uniforms:scene.children[0].material.uniforms})},
    }
    try {
      for (const scale of [.5,.67,.75,1]) {
        const w=Math.round(1079*scale),h=Math.round(1953*scale)
        pass.resize(w,h,1079,1953)
        for (const temporal of [false,true]) {
          frames=[]
          rainState.value.set(.1,.5,.8,.2)
          forestWeather.value.set(.4,.8,.3,.6)
          pass.render(renderer,1,view,temporal?reconstructed:null)
          assert.equal(frames.length,6)
          const last=frames.at(-1).uniforms
          assert.deepEqual(last.haloGain.value.toArray(),bloomGains(rainState.value,forestWeather.value,darkness.value).toArray())
          assert.equal(last.temporal.value,false) // restored on return
          for(let i=2;i<=4;i++){
            const prior=frames[i-1].target
            const frame=frames[i]
            const step=1.31*Math.max(.5,Math.min(1,Math.min(w/1079,h/1953)))
            assert.ok(Math.abs(frame.uniforms.pixel.value.x*prior.width-step)<1e-9)
            assert.equal(frame.target.width,Math.ceil(prior.width/2))
            assert.equal(frame.target.height,Math.ceil(prior.height/2))
          }
        }
      }
    } finally { pass.dispose(); reconstructed.dispose() }
  }
})
