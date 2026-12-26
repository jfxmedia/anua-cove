import test from 'node:test'
import assert from 'node:assert/strict'
import { ShoreBird } from '../src/shore-bird.js'
const perches=[{x:-5,y:1.1,z:8,type:'branch'},{x:5,y:1,z:4,type:'rock'}]
const env={bed:()=>0,surface:()=>0,clearGround:(x,z)=>Math.abs(x)<13&&z>0&&z<11,perches}
const far={x:20,z:20}
function step(b,from,to,player=far,hz=60) {
 for(let t=from;t<=to+1e-8;t+=1/hz)b.advance(t,player)
}
test('forages and visits the surveyed habitat rather than looping in place',()=>{
 const b=new ShoreBird(env,()=>-.12)
 step(b,0,90)
 assert(b.events.launches>2,JSON.stringify(b.events))
 assert(b.events.landings>1)
 assert(b.travel>1)
 assert(b.events.branch+b.events.rock>0)
})
test('flees approaching player onto surveyed perch',()=>{
 const b=new ShoreBird(env,()=>-.12)
 const player={...b.position}
 step(b,0,2.5,player)
 assert(b.events.flee>0)
 assert(b.events.launches>0)
 assert(Math.hypot(b.position.x-player.x,b.position.z-player.z)>2.5)
})
test('retreats from advancing swash, then resumes foraging',()=>{
 const b=new ShoreBird(env,(x,z,t)=>t<1?-.08:z<6.3?.1:-.15)
 step(b,0,5)
 assert(b.events.swash>0)
 assert(b.position.z>=6.3||b.position.y>0)
})
test('fixed-step behavior is independent of render cadence',()=>{
 const a=new ShoreBird(env,()=>-.12),b=new ShoreBird(env,()=>-.12)
 step(a,0,15,far,60);step(b,0,15,far,30)
 assert(Math.hypot(a.position.x-b.position.x,a.position.z-b.position.z)<.08)
 assert.equal(a.events.launches,b.events.launches)
})
test('landing uses exact measured support and never teleports during flight',()=>{
 const b=new ShoreBird(env,()=>-.12)
 b.advance(0,far)
 assert(b.launch(perches[0],0))
 let last={...b.position}
 for(let i=1;i<=120 && b.state==='flight';i++){
  b.advance(i/60,far)
  assert(Math.hypot(b.position.x-last.x,b.position.y-last.y,b.position.z-last.z)<.4)
  last={...b.position}
 }
 assert.equal(b.position.y,perches[0].y)
 assert.equal(b.position.x,perches[0].x)
 assert.equal(b.state,'perch')
})
