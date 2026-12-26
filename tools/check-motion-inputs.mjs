// Run with the built game served locally: PORT=4179 npm start, then PORT=4179
// CHROME=/path/to/chromium node tools/check-motion-inputs.mjs. No image capture.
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
  await page.goto(origin+'/gpu/?verify&msaa=1&motionInputs=1&stats=0')
  await page.waitForFunction(()=>document.body.dataset.ready==='true'||document.querySelector('#state a'),null,{timeout:480000})
  assert.equal(await page.getAttribute('body','data-ready'),'true',JSON.stringify(errors)+' '+await page.locator('#state').textContent())
  const result=await page.evaluate(async()=>{
    const v=anua.view, capture=async()=>{await anua.renderer.settle();return v.motion.inspect()}
    for(const id of ['waterMesh','waterParticles','waterParticleEffects'])if(document.getElementById(id).checked)document.getElementById(id).click()
    function step(t,offset=0,yaw=.83){anua.frame(-8.7+offset,-3.6,yaw,-.2,t,12)}
    step(4);const cold=await capture()
    step(4.03);const hold=await capture()
    step(4.06,.05,.85);const move=await capture()
    step(4.09,.05,-2.4);const cut=await capture()
    v.reset();step(4.10,.05,-2.4);const reset=await capture()
    return {driver:anua.driver,samples:v.samples,temporal:v.temporal,cold,hold,move,cut,reset}
  })
  console.log(JSON.stringify(result));assert.deepEqual(errors,[])
  assert.equal(result.samples,0);assert.equal(result.temporal,false)
  for(const f of [result.cold,result.hold,result.move,result.cut,result.reset]){
    assert(f.finite);assert.equal(f.tags.reduce((a,b)=>a+b,0),f.width*f.height)
  }
  for(const f of [result.cold,result.cut,result.reset]) assert.equal(f.accepted.reduce((a,b)=>a+b,0),0,'cut/reset reused motion')
  assert(result.hold.tags[4]>50,'no reactive water');assert(result.hold.accepted[1]>50,'no stable visible terrain')
  assert(result.move.meanFlow[1]>.1,'camera motion not measured')
  assert(result.hold.accepted[2]>5 && result.hold.meanFlow[2]>0,'moving hull not measured')
}finally{await browser.close()}
