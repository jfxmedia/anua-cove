// Executes the same real /gpu/ app in four *fresh*, sequential browser
// processes. Set CHROME to the local browser. Never start on a public URL.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdir, lstat } from 'node:fs/promises'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
const [dirA,dirB,out,axis,v1,v2]=process.argv.slice(2)
assert(dirA&&dirB&&out&&axis,'usage: node tools/island-abba.mjs BEFORE_DIST AFTER_DIST NEW_OUT_DIR build|mirrorPolicy|control|samples|scale|seaProfile|spatial|terrainBlocks|inletForecast|motionInputs [A B]')
const controls={samples:['MSAA',['1','4']],scale:['SCALE',['50','67','75','80','85','90','100']],seaProfile:['SEA_PROFILE',['full','foam-tail','foam-caps','bed-light','gradient','single-film','clear-gate']],spatial:['UPSCALE',['default','spatial']]}
const features=['terrainBlocks','inletForecast','motionInputs']
for (const f of features) controls[f]=['FEATURE_ON',['0','1']]
assert(['build','control','mirrorPolicy',...Object.keys(controls)].includes(axis),'Unknown axis')
if (controls[axis]) assert([v1,v2].every(v=>controls[axis][1].includes(v)) && v1!==v2, 'Declare two distinct supported values')
else assert(!v1&&!v2,'build/control compares builds without extra settings')
const root=dirname(fileURLToPath(import.meta.url)), dest=resolve(out)
for(const dist of [dirA,dirB]) assert((await lstat(resolve(dist,'gpu/index.html'))).isFile(),'Missing local /gpu/ build')
await mkdir(dirname(dest),{recursive:true})
await mkdir(dest) // Refuse stale or overwritten evidence.
const run=async(file,args,env)=>new Promise((ok,fail)=>{
  const child=spawn(process.execPath,[resolve(root,file),...args],{env,stdio:'inherit'})
  child.once('error',fail)
  child.once('exit',(code,signal)=>code===0?ok():fail(Error('Stopped: '+file+' ('+(signal||code)+')')))
})
const env={...process.env,ISLAND_GATES:'1',CAPTURE:'0',DPR:'1',MESH:'0',PARTICLE_SIM:'0',ISLAND_FEATURE:features.includes(axis)?axis:'',FEATURE_ON:'0',
  SCALE:'75',EFFECTS:'balanced',REFLECTIONS:'adaptive',MSAA:axis==='motionInputs'?'1':'4',UPSCALE:'default',SEA_PROFILE:'',
  VIEW_WIDTH:process.env.VIEW_WIDTH||'1079',VIEW_HEIGHT:process.env.VIEW_HEIGHT||'1953',FRAMES:process.env.FRAMES||'8'}
const names=['A1','B1','B2','A2']
for(const name of names){
  const a=name[0]==='A',spec={...env,DIST:resolve(a?dirA:dirB)}
  if(controls[axis])spec[controls[axis][0]]=a?v1:v2
  spec.MIRROR_POLICY_TRIAL=axis==='mirrorPolicy'?(a?'archive':'candidate'):''
  console.log(name,axis,spec.VIEW_WIDTH+'×'+spec.VIEW_HEIGHT,'scale='+spec.SCALE,'MSAA='+spec.MSAA)
  await run('mobile-loop.mjs',[resolve(dest,name)],spec)
}
console.log('ABBA complete. Gate the four folders using island-gate.mjs compare A1 B1 B2 A2',axis,'METRIC TARGETS MIN_WIN.')
