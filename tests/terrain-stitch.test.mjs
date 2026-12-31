import { test } from 'node:test'
import assert from 'node:assert/strict'
import { terrain, series, grid } from '../src/geometry.js'
import { land } from '../src/coast.js'
import { terrainStrip, distantGrid, weldTerrainNormals } from '../src/terrain-detail.js'
import { floorSample } from '../src/trail-floor.js'

const point = (attr, i) => [attr.getX(i), attr.getY(i), attr.getZ(i)]
const sampleEdge = (edge, z) => {
  const i = edge.findIndex(p => p[2] >= z)
  if (i <= 0) return edge[Math.max(0, i)][1]
  const a = edge[i-1], b = edge[i]
  return a[1] + (b[1]-a[1])*(z-a[2])/(b[2]-a[2])
}
const edges = indices => {
  const boundary = new Map()
  for (let i=0;i<indices.length;i+=3)
    for (const [a,b] of [[indices[i],indices[i+1]], [indices[i+1],indices[i+2]], [indices[i+2],indices[i]]]) {
      const key = a+','+b, reverse = b+','+a
      if (!boundary.delete(reverse)) {
        assert(!boundary.has(key), 'overlapping triangles')
        boundary.set(key,[a,b])
      }
    }
  return boundary
}

test('zipper strip preserves each original edge knot and exact sampled floor', () => {
  const left=[[0,0,0],[0,1,.25],[0,-.4,.6],[0,.2,1]],
    right=[[.6,.1,0],[.6,-.3,.5],[.6,.7,1]]
  const strip=terrainStrip(left,right)
  assert.equal(strip.indices.length/3,left.length+right.length-2)
  const points=strip.positions
  const boundary=edges(strip.indices)
  assert.equal(boundary.size,left.length+right.length)
  let area=0
  for(let i=0;i<strip.indices.length;i+=3){
    const [a,b,c]=strip.indices.slice(i,i+3).map(j=>3*j)
    const twice=(points[b+2]-points[a+2])*(points[c]-points[a])-(points[b]-points[a])*(points[c+2]-points[a+2])
    assert(twice>0)
    area+=twice*.5
    const x=(points[a]+points[b]+points[c])/3,z=(points[a+2]+points[b+2]+points[c+2])/3
    const y=(points[a+1]+points[b+1]+points[c+1])/3
    assert(Math.abs(floorSample([{sample:strip.sample}],x,z).y-y)<1e-6)
  }
  assert(Math.abs(area-Math.fround(.6))<1e-6)
  assert.equal(strip.sample(-.01,.3),null)
  assert.equal(strip.sample(.2,-.1),null)
})

test('home and cliff strips match the survey grids at either LOD, including normals', () => {
  const meshes=[]
  const env={compact:false, material:(name,flags)=>({name,flags}), add:(geometry,material,cast=true,reflect=true)=>{
    const mesh={geometry,material,cast,reflect,userData:{}}
    meshes.push(mesh)
    return mesh
  }}
  terrain(env)
  const blockers=meshes.filter(m=>m.material.flags.some(f=>f==='GROUND'||f==='HEADLAND'))
  assert.equal(blockers.length,env.floorPatches.length+5)
  for(const m of blockers)assert(m.cast&&m.reflect,m.name)
  const home=meshes.find(m=>m.name==='Forest floor, sand fan and seabed'),
    foothill=meshes.find(m=>m.name==='Western foothills'),
    south=meshes.filter(m=>m.name==='Southern escarpment'),
    ridge=meshes.filter(m=>m.name==='Lacandon ridge'),
    transition=meshes.find(m=>m.name==='Eastern seabed transition')
  const homeGrid=env.floorPatches[0], H=homeGrid.x.length, J=homeGrid.z.length
  const first=south[0], [W,R]=first.userData.gridSize
  const p=home.geometry.attributes.position, q=first.geometry.attributes.position
  const n=home.geometry.attributes.normal, m=first.geometry.attributes.normal
  const t=transition.geometry.attributes.position, v=transition.geometry.attributes.normal
  const westCount=t.count-R, baseSouth=series(-240,-80,64).slice(0,-1).length
  const west=[]
  for(let j=0;j<J&&homeGrid.z[j]<=20;j++){
    const i=(j+1)*H-1, k=baseSouth+j
    assert.deepEqual(point(t,k),point(p,i))
    assert.deepEqual(point(v,k),point(n,i))
    west.push(point(p,i))
  }
  for(let j=0;j<R;j++){
    assert.deepEqual(point(t,westCount+j),point(q,j*W))
    assert.deepEqual(point(v,westCount+j),point(m,j*W))
  }
  // Confirm this fixture catches the original real bug: its old eastern
  // two-metre Z knots disagree by >10 cm with the original home polyline.
  assert(Math.abs(sampleEdge(west,-48)-land(48,-48))>.1)
  const idx=transition.geometry.index.array
  assert.equal(idx.length/3,t.count-2)
  const extra=idx.length/3-2*(R-1)
  assert(extra>0&&extra<500)
  const perimeter=edges(idx)
  assert.equal(perimeter.size,t.count)
  for(let j=0;j<westCount-1;j++)assert(perimeter.has(j+','+(j+1)))
  for(let j=0;j<R-1;j++)assert(perimeter.has((westCount+j+1)+','+(westCount+j)))
  const expectedArea=(t.getX(westCount)-t.getX(0))*(t.getZ(westCount-1)-t.getZ(0))
  let area=0
  for(let i=0;i<idx.length;i+=3){
    const [a,b,c]=idx.slice(i,i+3).map(Number)
    const twice=(t.getZ(b)-t.getZ(a))*(t.getX(c)-t.getX(a))-(t.getX(b)-t.getX(a))*(t.getZ(c)-t.getZ(a))
    assert(twice>0)
    area+=twice*.5
    const x=(t.getX(a)+t.getX(b)+t.getX(c))/3,z=(t.getZ(a)+t.getZ(b)+t.getZ(c))/3
    const y=(t.getY(a)+t.getY(b)+t.getY(c))/3
    assert(Math.abs(floorSample(env.floorPatches,x,z).y-y)<1e-5)
  }
  assert(Math.abs(area-expectedArea)<1e-6)
  const far=edges(distantGrid(W,R,Uint32Array))
  for(let j=0;j<R-1;j++)assert(far.has(j*W+','+((j+1)*W)))

  const horizontal=(mesh,which,attribute='position') => {
    const [w,h]=mesh.userData.gridSize
    return Array.from({length:w},(_,i)=>point(mesh.geometry.attributes[attribute],(which?h-1:0)*w+i))
  }
  const vertical=(mesh,which,attribute='position') => {
    const [w,h]=mesh.userData.gridSize
    return Array.from({length:h},(_,j)=>point(mesh.geometry.attributes[attribute],j*w+(which?w-1:0)))
  }
  const northHome=Array.from({length:H},(_,i)=>point(p,(J-1)*H+i))
  assert.deepEqual(northHome,horizontal(foothill,false))
  assert.deepEqual(Array.from({length:H},(_,i)=>point(n,(J-1)*H+i)),horizontal(foothill,false,'normal'))
  const homeEast=Array.from({length:J},(_,j)=>point(p,(j+1)*H-1)).filter(p=>p[2]>=20)
  assert.deepEqual([...homeEast,...vertical(foothill,true).slice(1)],vertical(ridge[0],false))
  const homeNormals=Array.from({length:J},(_,j)=>j).filter(j=>p.getZ((j+1)*H-1)>=20).map(j=>point(n,(j+1)*H-1))
  assert.deepEqual([...homeNormals,...vertical(foothill,true,'normal').slice(1)],vertical(ridge[0],false,'normal'))
  let strips=0
  function checkSeam(left,right){
    const a=vertical(left,true),b=vertical(right,false)
    if(a[0][0]===b[0][0]){
      assert.deepEqual(a,b)
      assert.deepEqual(vertical(left,true,'normal'),vertical(right,false,'normal'))
      return
    }
    const bridge=meshes.find(m=>m.name===right.name+' transition')
    const {position,normal}=bridge.geometry.attributes
    const normals=vertical(left,true,'normal').concat(vertical(right,false,'normal'))
    assert.equal(position.count,a.length+b.length)
    assert.equal(edges(bridge.geometry.index.array).size,position.count)
    a.concat(b).forEach((v,i)=>{
      assert.deepEqual(point(position,i),v)
      assert.deepEqual(point(normal,i),normals[i])
    })
    strips++
  }
  for(let i=0;i<south.length;i++){
    if(i>0){
      checkSeam(south[i-1],south[i])
      checkSeam(ridge[i-1],ridge[i])
    }
    assert.deepEqual(horizontal(south[i],true),horizontal(ridge[i],false).slice(i===0?1:0))
    assert.deepEqual(horizontal(south[i],true,'normal'),horizontal(ridge[i],false,'normal').slice(i===0?1:0))
  }
  assert.equal(strips,2)
  assert.equal(floorSample(env.floorPatches,458,160).y,118)
  const faces=meshes.filter(m=>m.material.flags.includes('CLIFF'))
  assert.equal(faces.length,6)
  for(const {geometry} of faces){
    const {shade,position}=geometry.attributes
    let count=0
    for(let i=0;i<shade.count;i++){
      if(shade.getZ(i)<-.9 && position.getY(i)>0) count++
    }
    assert(count>0)
  }
  assert.deepEqual(point(t,westCount-1),horizontal(ridge[0],false)[0])
  assert.deepEqual(point(t,t.count-1),horizontal(ridge[0],false)[1])
  assert.deepEqual(point(v,westCount-1),horizontal(ridge[0],false,'normal')[0])
  assert.deepEqual(point(v,t.count-1),horizontal(ridge[0],false,'normal')[1])
  console.log('Eastern seabed strip:', { triangles:idx.length/3, addedTriangles:extra, watertightArea:area })
})


test('normal welding changes only shared border normals and is deterministic and idempotent', () => {
  const make=()=>[
    grid([0,.5,1],[0,.5,1], (x,z)=>x*.3+z*.2),
    grid([1,1.5,2],[0,.5,1], (x,z)=>.3-(x-1)*.7+z*.2),
  ]
  const pair=make()
  const original=pair.map(g=>({
    positions:g.attributes.position.array.slice(),
    normals:g.attributes.normal.array.slice(),
    indices:g.index.array.slice(),
  }))
  const patches=pair.map(geometry=>({geometry,columns:3,rows:3}))
  assert.notDeepEqual(point(pair[0].attributes.normal,5),point(pair[1].attributes.normal,3))
  assert.equal(weldTerrainNormals(patches),3)
  for(let j=0;j<3;j++)
    assert.deepEqual(point(pair[0].attributes.normal,2+3*j),point(pair[1].attributes.normal,3*j))
  for(let k=0;k<pair.length;k++){
    const g=pair[k]
    assert.deepEqual(g.attributes.position.array,original[k].positions)
    assert.deepEqual(g.index.array,original[k].indices)
    for(let i=0;i<9;i++)if(i%3!==(k===0?2:0))
      assert.deepEqual(g.attributes.normal.array.slice(3*i,3*i+3),original[k].normals.slice(3*i,3*i+3))
  }
  const expected=pair.map(g=>g.attributes.normal.array.slice())
  assert.equal(weldTerrainNormals(patches),0)
  const reversed=make()
  assert.equal(weldTerrainNormals(reversed.map(geometry=>({geometry,columns:3,rows:3})).reverse()),3)
  assert.deepEqual(reversed.map(g=>g.attributes.normal.array),expected)
})
