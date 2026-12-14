// Produce a standalone, offline explorable trace of the actual shore solver.
// No game code is imported by the resulting page.
import { readFile, writeFile } from 'node:fs/promises'
import { Swash } from '../src/swash.js'
import { tide, setSwellField } from '../src/surf.js'
import sharp from 'sharp'
setSwellField(await sharp('public/assets/swell.png').raw().toBuffer())
const s = new Swash()
const points = [0.42, 0.984375, 1.83].map((z) =>
  s.cells.find((p) => Math.abs(p.z - z) < 0.045 && Math.abs(p.x) < 0.08),
)
s.cells = points
const set = []
for (const hour of [7.1, 9.7, 13.8]) {
  s.reset()
  const traces = points.map(({ x, y, z }) => ({ x, y, z, data: [] }))
  for (let j = 0; j <= 240; j++) {
    const t = j / 10
    s.update(t, hour)
    for (const [i, { x, y, z, i: k }] of points.entries()) {
      traces[i].data.push([
        Math.round((tide(x, z, t) - y) * 1000),
        Math.round(s.film[k] * 1000),
        Math.round(s.wet[k] * 1000),
      ])
    }
  }
  set.push(traces)
}
const shot = (await readFile('docs/runup.png')).toString('base64')
const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>After a wave · Anua Cove</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f6f5ef;color:#183630;font:16px/1.48 system-ui,sans-serif}
main{max-width:940px;margin:auto;padding:clamp(16px,4vw,44px)}
header{position:relative;color:white;overflow:hidden;border-radius:12px;background:#16382d}
header img,header:after{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:50% 64%}
header:after{content:"";background:linear-gradient(100deg,#0b231ffa, #0e241fbc 61%,#0e241f8c 100%)}
header div{position:relative;z-index:2;padding:24px 26px 29px}header small{font-weight:600;letter-spacing:2px;font-size:11px}
h1{font:normal clamp(32px,6vw,49px)/1.09 Georgia,serif;margin:24px 0 8px;letter-spacing:-.6px}
header p{max-width:425px;margin:0;color:#fafaf7;font-size:15px}
.options,.readout,.scrub{display:flex;align-items:center;gap:12px;margin:20px 0}
label{font-size:13px;flex:1;color:#3c5952}select{display:block;background:white;color:#173e33;border-radius:7px;margin-top:5px;border:1px solid #ccd3ca;padding:11px 7px;width:100%;font:500 15px system-ui}
section{background:white;padding:4px clamp(10px,3vw,24px);border-radius:12px;border:1px solid #dfe3dc}
.readout{margin-bottom:0}.readout span{flex:1;font-size:14px;font-weight:600}.readout b{font-size:clamp(20px,5vw,32px);font-variant-numeric:tabular-nums;display:block;font-weight:500;color:#183630}
svg{width:100%;display:block;margin:4px auto 0;touch-action:pan-y;cursor:crosshair}input{min-width:0;flex:1;width:100%;accent-color:#205348}
output{font-variant-numeric:tabular-nums;font-weight:550}p{margin:12px 0 17px}footer{color:#4c675e;font-size:13px;margin:16px 0}button{background:#205348;border:none;border-radius:6px;color:white;padding:10px 14px;font:500 15px system-ui}
button,select,input{cursor:pointer}@media(max-width:480px){.readout span{font-size:12px}.readout{gap:4px}main{padding:12px}.options{gap:7px}header div{padding:18px}header p{font-size:14px}}
</style></head><body>
<main>
<header><img alt="" src="data:image/png;base64,${shot}"><div><small>ANUA COVE  /  FIELD NOTES</small>
<h1>After a wave</h1><p>Watch the surface film drain while the sand stays damp. Move up the beach or change the time to see how quickly each dries.</p></div></header>
<div class="options"><label>Beach position<select id="place"><option>Lower shore</option><option selected>Middle shore</option><option>Upper shore</option></select></label>
<label>Time of day<select id="hour"><option>07:06</option><option selected>09:42</option><option>13:48</option></select></label></div>
<section>
<div class="readout"><span style="color:#126391">Sea vs. bed<b id="level"></b></span><span style="color:#008572">Surface film<b id="film"></b></span><span style="color:#995519">Sand moisture<b id="pore"></b></span></div>
<svg id="plot" role="img" aria-label="Wave height relative to the sand, free surface film and retained moisture over 24 seconds"></svg>
<div class="scrub"><button id="play">Play</button><input aria-label="Simulation time" id="time" type="range" min="0" max="240" value="20"><output id="stamp"></output></div>
<p id="state"></p></section>
<footer>Recorded from Anua Cove’s shore simulation at 0.1-second intervals. Percentages are normalized model values. Positive water height means the wave covers this patch. Drying is accelerated in the game. The chart shows one transect across open sand.</footer>
</main>
<script>
const traces=${JSON.stringify(set)}, get=id=>document.getElementById(id)
const plot=get('plot'),input=get('time'),play=get('play')
let frame,active=false
function selected(){return traces[get('hour').selectedIndex][get('place').selectedIndex]}
function draw(){
const width=Math.max(270,plot.clientWidth),left=43,right=width-10,h=254
const data=selected().data
plot.setAttribute('viewBox','0 0 '+width+' '+h)
const X=i=>left+(right-left)*i/240
const Y=(v,k)=>k?210-v*.104:53-v*.103
let body=''
const line=(x,y,a,b,color)=>'<path d="M'+x+' '+y+'L'+a+' '+b+'" fill="none" stroke="'+color+'" />'
const text=(x,y,str,align='end')=>'<text x="'+x+'" y="'+y+'" text-anchor="'+align+'" font-size="11" fill="#526760">'+str+'</text>'
for(const [v,k,label] of [[300,0,'+30'],[0,0,'0 cm'],[-300,0,'−30'],[1000,1,'100%'],[500,1,'50%'],[0,1,'0%']]){
const y=Y(v,k)
body+=line(left,y,right,y,!v&&!k?'#a1b6bf':'#e5eae7')+text(left-6,y+4,label)
}
for(let i=0;i<=240;i+=40)body+=text(X(i),231,i/10+'s',i===240?'end':'middle')
for(const k of [0,2,1]){
const path=data.map((r,i)=>(i?'L':'M')+X(i).toFixed(2)+' '+Y(r[k],k).toFixed(2)).join('')
body+='<path d="'+path+'" stroke="'+['#126391','#008572','#b56a25'][k]+'" stroke-linejoin="round" stroke-width="2.35" fill="none"/>'
}
plot.innerHTML=body+'<g id="cursor"></g>'
frame=()=>{
 const i=+input.value,values=data[i],x=X(i)
 get('cursor').innerHTML=line(x,6,x,214,'#29443b')+values.map((v,k)=>'<circle cx="'+x+'" cy="'+Y(v,k)+'" r="4" stroke="white" fill="'+['#126391','#008572','#b56a25'][k]+'"/>').join('')
 get('stamp').value=(i/10).toFixed(1)+' s'
 get('level').textContent=(values[0]>0?'+':'')+(values[0]/10).toFixed(1)+' cm'
 for(let k=1;k<=2;k++)get(k===1?'film':'pore').textContent=(values[k]/10).toFixed(1)+'%'
 get('state').textContent=values[0]>=0?'A wave covers the patch and replenishes both layers.':values[1]>380?'A thin film remains on the exposed sand.':values[2]>450?'Most of the sheen has gone. The damp grains still look darker.':'This patch is drying between waves.'
}
frame()
}
function pause(){active=false;play.textContent='Play'}
function move(event){
 const x=event.clientX-plot.getBoundingClientRect().left
 input.value=Math.round(240*(x-43)/(plot.clientWidth-53))
 pause();frame()
}
plot.onpointerdown=e=>{plot.setPointerCapture(e.pointerId);move(e)}
plot.onpointermove=e=>{if(plot.hasPointerCapture(e.pointerId))move(e)}
play.onclick=()=>{
 if(active){pause();return}
 if(+input.value===240)input.value=0
 active=true;play.textContent='Pause'
 const offset=performance.now()-Number(input.value)*100
 function loop(now){if(!active)return;input.value=Math.floor((now-offset)/100);frame();if(+input.value<240)requestAnimationFrame(loop);else pause()}
 requestAnimationFrame(loop)
}
input.oninput=()=>{pause();frame()}
get('place').onchange=get('hour').onchange=window.onresize=draw
draw()
</script></body></html>`
await writeFile('docs/waterline.html', html)
