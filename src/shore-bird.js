import { clamp, land, rng, shore } from './coast.js'
import { nearby } from './collisions.js'

const TAU = Math.PI * 2
const STEP = 1 / 60
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)
const angle = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a))
const heading = (a, b) => Math.atan2(b.x - a.x, b.z - a.z)
const mix = (a, b, t) => a + (b - a) * t

// Stable sites are measured from the actual generated tree paths and solid
// rock surfaces. They are independent of graphics culling and the observer.
export function birdHabitat(colliders, branches, bed = land) {
  function surface(x, z) {
    let y = bed(x, z)
    for (const o of nearby(colliders, x, z)) if (o.shape) y = Math.max(y, o.shape.height(x, z))
    return y
  }
  function clearGround(x, z) {
    if (Math.abs(x) > 13 || z < shore(x) - 0.4 || z > 11) return false
    const y = bed(x, z)
    return surface(x, z) - y < 0.025 && !nearby(colliders, x, z).some(o =>
      o.kind === 'tree' && Math.hypot((x - o.x) / (o.rx + 0.15), (z - o.z) / (o.rz + 0.15)) < 1 &&
      (o.bottom ?? y) < y + 0.22)
  }
  const rocks = []
  for (const o of colliders) {
    if (!o.shape || Math.abs(o.x) > 14 || o.z > 15 || o.z < -3) continue
    let best = null
    for (const u of [-0.35, 0, 0.35]) for (const v of [-0.35, 0, 0.35]) {
      const x = o.x + u * o.rx, z = o.z + v * o.rz, y = o.shape.height(x, z)
      if (!Number.isFinite(y) || y < bed(x, z) + 0.19) continue
      // Both feet and the body need an actual ledge, rather than one triangle tip.
      const neighbors = [[-0.035, 0], [0.035, 0], [0, -0.035], [0, 0.035]]
      if (neighbors.some(([dx,dz]) => Math.abs(o.shape.height(x+dx,z+dz)-y) > 0.035)) continue
      if (!best || y > best.y) best = { x, y, z, type: 'rock' }
    }
    if (best) rocks.push(best)
  }
  return { bed, surface, clearGround, perches: [...branches, ...rocks] }
}

export class ShoreBird {
  constructor(habitat, level, seed = 28417) {
    this.habitat = habitat
    this.level = level
    this.seed = seed
    this.reset()
  }
  reset() {
    this.random = rng(this.seed)
    this.time = null
    this.accumulator = 0
    this.state = 'scan'
    this.age = 0
    this.decision = 0.8
    this.alarm = 0
    this.target = null
    this.site = null
    this.visits = new Map()
    this.yaw = -0.9
    this.pitch = this.bank = this.speed = this.travel = this.phase = 0
    this.headYaw = this.headPitch = this.lookYaw = 0
    this.headTimer = 0
    this.position = { x: -2.6, z: 5.4, y: 0 }
    if (!this.habitat.clearGround(this.position.x, this.position.z)) {
      for (let i = 0; i < 80; i++) {
        const x = -2.6 + (this.random() - 0.5) * 5, z = 4 + this.random() * 3
        if (this.habitat.clearGround(x, z)) { this.position.x = x; this.position.z = z; break }
      }
    }
    this.position.y = this.habitat.bed(this.position.x, this.position.z)
    this.events = { ground: 0, flee: 0, swash: 0, launches: 0, landings: 0, branch: 0, rock: 0 }
  }
  setState(state, time) {
    this.state = state
    this.age = 0
    this.decision = time
  }
  water(x, z, t) { return this.level(x, z, t) - this.habitat.bed(x, z) }
  ground(x,z,t) {
    return this.habitat.clearGround(x,z) && this.water(x,z,t) < 0.012
  }
  chooseGround(player, t, panic = false, wet = false) {
    const p = this.position
    let best = null, score = -Infinity
    for (let i = 0; i < 26; i++) {
      const a = this.random() * TAU, r = (panic || wet ? 0.65 : 0.3) + this.random() * (panic ? 4.2 : 2.1)
      const x = p.x + Math.sin(a)*r, z = p.z + Math.cos(a)*r
      if (!this.ground(x,z,t) || !this.ground(mix(p.x,x,0.55),mix(p.z,z,0.55),t)) continue
      const d = Math.hypot(x-player.x,z-player.z)
      if (d < (panic ? 2.7 : 3.7)) continue
      const water = this.water(x,z,t)
      const threat = panic ? Math.min(12,d)*1.8 : Math.min(6,d)*0.15
      const hazard = wet ? -8*water + (z-p.z)*0.7 : -Math.abs(water+0.035)*2.5
      const s = threat + hazard - r*0.18 + this.random()*0.5
      if (s > score) { score=s; best={x,z,y:this.habitat.bed(x,z),type:'sand'} }
    }
    return best
  }
  pickPerch(player, t, panic) {
    let best = null, score = -Infinity
    for (const site of this.habitat.perches) {
      const d = distance(site,this.position), safe = distance(site,player)
      if (site === this.site || d < 1.2 || d > 23 || safe < 3.8 ||
          this.level(site.x,site.z,t) > site.y-0.04) continue
      // Favor fresh reachable sites, height and distance when alarmed.
      const s = -0.25*d + (panic? Math.min(10,safe)*0.45 + Math.min(4,site.y)*0.5 : 0) -
        Math.max(0,8-(t-(this.visits.get(site) ?? -100)))*0.15 + this.random()*2.1
      if (s > score) { score=s; best=site }
    }
    return best
  }
  launch(dest,t) {
    if (!dest) return false
    const p = this.position, d=distance(p,dest)
    const bearing=heading(p,dest)
    let ceiling=Math.max(p.y,dest.y)+0.48
    for(let i=1;i<12;i++) {
      const u=i/12, x=mix(p.x,dest.x,u),z=mix(p.z,dest.z,u)
      ceiling=Math.max(ceiling,this.habitat.surface(x,z)+0.65)
    }
    const duration=clamp(d/6.4+0.42,0.75,4.4)
    this.flight={from:{...p},to:dest,ceiling,duration,bearing,bend:(this.random()-.5)*Math.min(1.1,d*.13)}
    this.site=null
    this.target=null
    this.setState('flight',duration)
    this.events.launches++
    return true
  }
  // One shared update clock, no frame-rate-dependent behavior decisions.
  advance(time, player) {
    if (this.time===null || time<this.time) { this.time=time; return }
    this.accumulator+=Math.min(0.35,time-this.time)
    this.time=time
    for(let i=0; this.accumulator>=STEP && i<22; i++){
      this.accumulator-=STEP
      this.tick(STEP,time-this.accumulator,player)
    }
  }
  tick(dt,t,player) {
    const p=this.position
    this.age+=dt
    this.headTimer-=dt
    const threat=distance(p,player)
    this.alarm=clamp(this.alarm+dt*(threat<3.4? 2.5 : threat<5? 0.4 : -0.32))
    if(this.headTimer<=0) {
      this.lookYaw=threat<5 ? clamp(angle(this.yaw,heading(p,player)),-1.1,1.1) : (this.random()-.5)*2.1
      this.headTimer=0.09+this.random()*.62
    }
    this.headYaw=mix(this.headYaw,this.lookYaw,1-Math.exp(-23*dt))
    if(this.state==='flight') {
      const {from,to,bend,duration,ceiling,bearing}=this.flight
      const u=clamp(this.age/duration)
      // Fast middle segment, a real ascent and a flared, decelerating approach.
      const s=u*u*(3-2*u), arc=Math.sin(Math.PI*s)
      const nx=mix(from.x,to.x,s)+Math.cos(bearing)*bend*arc
      const nz=mix(from.z,to.z,s)-Math.sin(bearing)*bend*arc
      let ny=mix(from.y,to.y,s)+arc*Math.max(.42,ceiling-(from.y+to.y)/2)
      if(u>.1 && u<.9) ny=Math.max(ny,this.habitat.surface(nx,nz)+.14)
      const velocity=Math.hypot(nx-p.x,nz-p.z)/dt
      let dir=velocity>.03? Math.atan2(nx-p.x,nz-p.z):this.yaw
      if(Number.isFinite(to.yaw)&&u>.85) {
        const aligned=Math.abs(angle(dir,to.yaw))<Math.PI/2?to.yaw:to.yaw+Math.PI
        dir+=angle(dir,aligned)*clamp((u-.85)/.15)
      }
      const turn=angle(this.yaw,dir)
      this.yaw+=clamp(turn,-dt*12,dt*12)
      this.bank=mix(this.bank,clamp(-turn*1.5,-.55,.55),dt*8)
      this.pitch=mix(this.pitch,-Math.atan2(ny-p.y,Math.max(.02,Math.hypot(nx-p.x,nz-p.z))),dt*12)
      this.speed=velocity
      p.x=nx;p.z=nz;p.y=ny
      this.phase+=TAU*(u<.22? 12.5 : u>.78? 11.7 : 9.8)*dt
      if(u===1) {
        Object.assign(p,{x:to.x,y:to.y,z:to.z})
        if(to.type==='sand' && !this.ground(to.x,to.z,t)) {
          if(this.launch(this.pickPerch(player,t,true)??this.chooseGround(player,t,true,true),t))return
        }
        this.site=to.type==='sand'? null:to
        if(Number.isFinite(to.yaw))this.lookYaw=clamp(angle(this.yaw,to.yaw),-1,1)
        this.visits.set(to,t)
        this.events.landings++
        if(to.type==='branch')this.events.branch++
        if(to.type==='rock')this.events.rock++
        if(to.type==='sand')this.events.ground++
        this.speed=0
        this.setState(this.site?'perch':'scan',.6+this.random()*2.2)
      }
      return
    }
    this.bank=mix(this.bank,0,dt*15)
    this.pitch=mix(this.pitch,0,dt*15)
    const wet=!this.site && (this.water(p.x,p.z,t)>.007 ||
      this.water(p.x-.19*Math.sin(this.yaw),p.z-.19*Math.cos(this.yaw),t)>.018)
    if((threat<2.6 || (this.site&&threat<4.2)) && this.alarm>.2) {
      if(this.launch(this.pickPerch(player,t,true)??this.chooseGround(player,t,true,wet),t)) { this.events.flee++;return }
    }
    if(wet && this.state!=='retreat'){
      const target=this.chooseGround(player,t,false,true)
      this.events.swash++
      if(target){this.target=target;this.setState('retreat',1.7)}
      else if(this.launch(this.pickPerch(player,t,true),t))return
    } else if(threat<4.1 && !this.site && this.state!=='retreat'){
      const target=this.chooseGround(player,t,true,false)
      if(target){this.target=target;this.events.flee++;this.setState('retreat',1.9)}
      else if(this.launch(this.pickPerch(player,t,true),t))return
    }
    if(this.site){
      if(this.age>=this.decision){
        const dest=this.chooseGround(player,t,false,false)
        if(this.launch(dest??this.pickPerch(player,t,false),t))return
        this.decision+=1
      }
    } else if(this.target) {
      const d=distance(p,this.target)
      if(d<.055 || this.age>this.decision){
        this.target=null;this.setState('peck',.21+this.random()*.4);this.speed=0
      }else{
        const targetYaw=heading(p,this.target)
        this.yaw+=clamp(angle(this.yaw,targetYaw),-18*dt,18*dt)
        const desired=this.state==='retreat'?2.15:0.68+0.35*Math.sin(this.age*12)
        this.speed=mix(this.speed,desired,1-Math.exp(-18*dt))
        const step=Math.min(d,this.speed*dt),x=p.x+Math.sin(this.yaw)*step,z=p.z+Math.cos(this.yaw)*step
        if(this.habitat.clearGround(x,z) && (wet?this.water(x,z,t)<=this.water(p.x,p.z,t)+.006:this.water(x,z,t)<.025)){
          p.x=x;p.z=z;p.y=this.habitat.bed(x,z);this.travel+=step
        }else{
          this.target=null;this.setState('scan',.15);this.speed=0
        }
      }
    } else if(this.age>=this.decision) {
      // Risk and opportunities change on every decision, not canned routes.
      if(this.random()<.19 && this.launch(this.pickPerch(player,t,false),t))return
      const dest=this.chooseGround(player,t,false,false)
      if(dest){this.target=dest;this.setState('walk',2.5)}
      else this.setState('scan',.5)
    }
    this.headPitch=this.state==='peck'? -0.78*Math.sin(Math.PI*clamp(this.age/this.decision)):0
    if(!this.target)this.speed=mix(this.speed,0,dt*16)
  }
}
