// Numeric browser check (no rendered previews). Serve the built game locally.
import assert from 'node:assert/strict'
import { launchGpu } from './browser.mjs'
const origin='http://127.0.0.1:'+(process.env.PORT||3000)
const browser=await launchGpu(),errors=[]
try{
  const page=await browser.newPage({viewport:{width:192,height:288},deviceScaleFactor:1,isMobile:true,hasTouch:true})
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort())
  await page.addInitScript(()=>new MutationObserver((_,o)=>{if(document.body?.dataset.ready==='true'){anua.stop();o.disconnect()}}).observe(document,{subtree:true,attributes:true,attributeFilter:['data-ready']}))
  await page.goto(origin+'/gpu/?verify&msaa=1&upscale=reconstruct&stats=0')
  await page.waitForFunction(()=>document.body.dataset.ready==='true'||document.querySelector('#state a'),null,{timeout:480000})
  assert.equal(await page.getAttribute('body','data-ready'),'true',JSON.stringify(errors)+' '+await page.locator('#state').textContent())
  const result=await page.evaluate(async()=>{
    const v=anua.view, capture=async()=>{await anua.renderer.settle();return v.reconstruction.inspect()}
    const scale=document.getElementById('renderScale')
    scale.value='75';scale.dispatchEvent(new Event('change'))
    for(const id of ['waterMesh','waterParticles','waterParticleEffects'])if(document.getElementById(id).checked)document.getElementById(id).click()
    const step=(t,offset=0,yaw=.83,h=12)=>anua.frame(-8.7+offset,-3.6,yaw,-.2,t,h)
    step(4);const cold=await capture()
    step(4.03);const hold=await capture()
    step(4.06,.05,.85);const move=await capture()
    step(4.09,.05,-2.4);const cut=await capture()
    v.reset();step(4.10,.05,-2.4);const reset=await capture()
    step(4.13,.05,-2.4,16);const hour=await capture()
    return {driver:anua.driver,samples:v.samples,legacyTemporal:v.temporal,active:v.reconstruction.active,
      motionOnly:!!v.motion,nominalRestored:v.reconstruction.nominalProjection===null,cold,hold,move,cut,reset,hour}
  })
  console.log(JSON.stringify(result));assert.deepEqual(errors,[])
  assert.equal(result.samples,0);assert.equal(result.legacyTemporal,false)
  assert(result.active&&!result.motionOnly&&result.nominalRestored)
  assert.deepEqual(result.hold.input,[144,216])
  for(const f of [result.cold,result.hold,result.move,result.cut,result.reset,result.hour]){
    assert.equal(f.tags.reduce((a,b)=>a+b,0),f.width*f.height)
    assert.equal(f.reuse[0],0);assert.equal(f.reuse[4],0)
  }
  for(const f of [result.cold,result.cut,result.reset,result.hour])
    assert.equal(f.reuse.reduce((a,b)=>a+b,0),0,'invalid frame reused history')
  assert(result.hold.tags[4]>50,'no reactive water')
  assert(result.hold.reuse[1]>50,'no stable visible terrain history')
  assert(result.hold.reuse[2]>5,'no independently moving hull history')
  assert.notDeepEqual(result.cold.jitter,result.hold.jitter)
}finally{await browser.close()}
