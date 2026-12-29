// Pressure is an independent signal. PCHIP on normalized arc length for
// generated phrases, limited kinematic cues, exact supplied pressure anchors.
(function(root){
'use strict'
const clip=(v,l=0,h=1)=>Math.max(l,Math.min(h,v))
// Geometry stays separate from pressure and time. One output anchor per input
// event, including stationary contacts. No smoothing is baked into the file.
function checkPathMode(mode){
 if(!['legacy','bounded','steady'].includes(mode))throw Error('pathMode 可选 steady、bounded 或 legacy')
 return mode
}
function penPath(raw,width,mode,motion){
 if(checkPathMode(mode)==='legacy')return null
 const points=raw.map(q=>q.slice()),last=points.length-1
 const length=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])
 const arc=[0]
 for(let i=1;i<=last;i++)arc.push(arc[i-1]+length(raw[i-1],raw[i]))
 // Detect turns over a physical window. A tiny, densely sampled wobble
 // should not break a long stroke into a series of unrelated segments.
 const cuts=[0],window=.55*width
 let l=0,r=0,best=-1,score=0
 for(let i=1;i<last;i++){
  while(l<i-1&&arc[l+1]<=arc[i]-window)l++
  r=Math.max(i+1,r)
  while(r<last&&arc[r]<arc[i]+window)r++
  const a=raw[l],q=raw[i],b=raw[r],d=length(a,q)*length(q,b)
  const turn=d?1-((q[0]-a[0])*(b[0]-q[0])+(q[1]-a[1])*(b[1]-q[1]))/d:0
  if(best>0&&arc[i]-arc[best]>window){cuts.push(best);best=-1;score=0}
  if(turn>.115&&turn>score){best=i;score=turn}
 }
 if(best>0)cuts.push(best)
 cuts.push(last)
 if(mode==='steady'&&!['dot','sweep','left','right'].includes(motion)){
  for(let k=1;k<cuts.length;k++){
   const i=cuts[k-1],j=cuts[k],a=raw[i],b=raw[j],d=length(a,b)
   if(j-i<2||d<width*2.6||arc[j]-arc[i]>d*1.065)continue
   const dx=b[0]-a[0],dy=b[1]-a[1],horizontal=Math.abs(dx)>Math.abs(dy)
   if(Math.abs(horizontal?dy:dx)>.255*d||motion===(horizontal?'vertical':'horizontal'))continue
   // Keep inclination and endpoints. Reject broad arcs, backtracking and
   // pronounced bows instead of trying to recognize a character or radical.
   let max=0,prev=0
   const offsets=[]
   for(let n=i+1;n<j;n++){
    const x=raw[n][0]-a[0],y=raw[n][1]-a[1],along=(dx*x+dy*y)/d
    if(along<prev||along>d){max=Infinity;break}
    prev=along
    const offset=(dx*y-dy*x)/d
    offsets.push(offset);max=Math.max(max,Math.abs(offset))
   }
   const limit=Math.min(.36*width,.065*d)
   if(max>=limit)continue
   // A shallow, single-sided arch is common in a rising horizontal.
   // Keep most of that arch, while damping alternating deviations.
   const arch=horizontal&&(offsets.every(v=>v>=0)||offsets.every(v=>v<=0))
   const gain=(arch ? .24 : .86)*clip((1-max/limit)*3)
   for(let n=i+1;n<j;n++){
    const t=offsets[n-i-1]*gain/d
    points[n][0]+=dy*t;points[n][1]-=dx*t
   }
  }
 }
 // Chord-parameterized monotone cubics. At a sharp corner take separate
 // one-sided derivatives. Limit both handles' transverse displacement so
 // a short entry cannot pull the middle of a long stem away from its chord.
 const slopes=points.map((q,i)=>{
  if(!i||i===last)return null
  const a=points[i-1],b=points[i+1],h=length(a,q),k=length(q,b)
  if(!h||!k||((q[0]-a[0])*(b[0]-q[0])+(q[1]-a[1])*(b[1]-q[1]))<.13*h*k)return null
  return [0,1].map(axis=>{
   const u=(q[axis]-a[axis])/h,v=(b[axis]-q[axis])/k
   return u*v<=0?0:3*(h+k)/((2*k+h)/u+(2*h+k)/v)
  })
 })
 const segments=points.map((b,i)=>{
  if(!i)return null
  const a=points[i-1],d=length(a,b),dx=b[0]-a[0],dy=b[1]-a[1]
  function handle(v){
   if(!v||!d)return [0,0]
   const x=v[0]*d-dx,y=v[1]*d-dy
   const cross=Math.abs(dx*y-dy*x)
   const gain=cross?Math.min(1,.47*width*d/cross):1
   return [gain*v[0]*d-dx,gain*v[1]*d-dy]
  }
  return [handle(slopes[i-1]),handle(slopes[i])]
 })
 function at(i,t){
  const a=points[i-1],b=points[i],s=t*(1-t),[l,r]=segments[i]
  if(t===0||t===1)return (t?b:a).slice(0,2)
  return [0,1].map(k=>a[k]+(b[k]-a[k])*t+s*((1-t)*l[k]-t*r[k]))
 }
 return {points,at}
}
const curves={
 // Contact defaults for explicitly pressure-controlled marks. A flat loaded
 // brush and the side of a pastel stay broad; a burin bites and exits.
 oil:[[0,.57],[.16,.85],[.49,.81],[.8,.74],[1,.49]],
 pastel:[[0,.48],[.24,.76],[.65,.72],[.89,.65],[1,.39]],
 charcoal:[[0,.22],[.23,.67],[.55,.8],[.77,.59],[1,.18]],
 hatching:[[0,.26],[.24,.62],[.58,.71],[.87,.54],[1,.17]],
 pointillism:[[0,.63],[.36,.75],[.68,.64],[1,.71]],
 woodcut:[[0,.06],[.26,.73],[.53,.92],[.81,.64],[1,.07]],
 wash:[[0,.53],[.2,.78],[.69,.67],[1,.43]],
 sweep:[[0,.03],[.13,.79],[.33,.65],[.62,.50],[.78,.62],[.9,.49],[1,.01]],
 horizontal:[[0,.14],[.075,.91],[.21,.59],[.58,.46],[.84,.57],[.94,.88],[1,.23]],
 vertical:[[0,.12],[.085,.95],[.24,.72],[.54,.65],[.81,.52],[1,0]],
 left:[[0,.07],[.16,.97],[.43,.71],[.72,.4],[1,0]],
 right:[[0,.01],[.21,.26],[.59,.72],[.79,.99],[.86,.93],[1,.01]],
 dot:[[0,.04],[.34,.56],[.72,1],[.91,.81],[1,.3]],
 hook:[[0,.13],[.12,.81],[.48,.62],[.72,.74],[.84,.92],[.92,.32],[1,0]]
}
function hermite(a){
 const slopes=[]
 for(let i=1;i<a.length;i++)slopes.push((a[i][1]-a[i-1][1])/(a[i][0]-a[i-1][0]))
 const t=a.map((p,i)=>{
  if(!i)return slopes[0]
  if(i===a.length-1)return slopes[i-1]
  const l=slopes[i-1],r=slopes[i]
  if(l*r<=0)return 0
  const h=p[0]-a[i-1][0],k=a[i+1][0]-p[0]
  return 3*(h+k)/((2*k+h)/l+(2*h+k)/r)
 })
 return u=>{
  let i=0
  while(i<a.length-2&&u>a[i+1][0])i++
  const h=a[i+1][0]-a[i][0],v=clip((u-a[i][0])/h)
  return a[i][1]+(a[i+1][1]-a[i][1])*v*v*(3-2*v)+v*(1-v)*h*((1-v)*t[i]-v*t[i+1])
 }
}
const profiles=Object.fromEntries(Object.entries(curves).map(([k,v])=>[k,hermite(v)]))
// Sparse artistic pressure anchors refer to travel, not point indices.
// They remain independent of the number of points used to describe a turn.
function validatePressureCurve(curve){
 if(!Array.isArray(curve)||curve.length<2||curve.some((q,i)=>
  !Array.isArray(q)||q.length!==2||!q.every(x=>Number.isFinite(x)&&x>=0&&x<=1)||
  i>0&&q[0]<=curve[i-1][0])||curve[0][0]!==0||curve.at(-1)[0]!==1)
  throw new RangeError('pressureCurve 需要 [行程比例,力度]，两项均为 0–1，行程从 0 严格递增至 1')
 return curve
}
function forceProfile(m,options={}){
 const P=m.points,L=[0],gain=m.pressureGain??options.pressureGain??1
 const b=m.width
 const attack=m.attack??options.attack??1,release=m.release??options.release??1
 function scaled(p,u){
  const head=clip(1-u/.32),tail=clip((u-.65)/.35)
  return clip(p*gain*(1+(attack-1)*head*head*(3-2*head)+(release-1)*tail*tail*(3-2*tail)))
 }
 for(let i=1;i<P.length;i++)L.push(L[i-1]+Math.hypot(P[i][0]-P[i-1][0],P[i][1]-P[i-1][1]))
 const length=L.at(-1)||1,dx=P.at(-1)[0]-P[0][0],dy=P.at(-1)[1]-P[0][1]
 let kind=m.motion??options.motion??'auto'
 if(kind==='auto'&&profiles[options.medium])kind=options.medium
 if(kind==='auto'){
  kind=length<1.35*b?'dot':Math.abs(dx)>.89*length?'horizontal':dy>.89*length?'vertical':
   dy>0&&Math.hypot(dx,dy)>.84*length?(dx<0?'left':'right'):'sweep'
 }
 const curve=m.pressureCurve&&!m.pressure?hermite(validatePressureCurve(m.pressureCurve)):null
 const shape=profiles[kind]||profiles.sweep,turns=[],timed=m.times?.every(Number.isFinite)&&m.times.at(-1)>m.times[0]
 // Integrate turn over a nib-sized distance; ignore tiny mouse jitter and
 // allow a small release before changing direction rather than a fixed press.
 const span=Math.min(.16,.58*b/length)
 if(!m.pressure&&!curve)for(let j=1;j<P.length-1;j++){
  let l=j-1,r=j+1
  while(l>0&&L[j]-L[l]<span*length)l--
  while(r<P.length-1&&L[r]-L[j]<span*length)r++
  const a=Math.atan2(P[j][1]-P[l][1],P[j][0]-P[l][0])
  const z=Math.atan2(P[r][1]-P[j][1],P[r][0]-P[j][0])
  const bend=clip((1-Math.cos(z-a)-.14)*.75),u=L[j]/length
  if(!bend)continue
  const prev=turns.at(-1)
  if(prev&&u-prev.u<span*1.25){if(bend>prev.bend){prev.u=u;prev.bend=bend}}
  else turns.push({u,bend})
 }
 let tid=0,segment=1
 function sample(j,t,u){
  if(m.pressure){
   const a=m.pressure[j-1],z=m.pressure[j]??a
   return scaled(a+(z-a)*t*t*(3-2*t),u)
  }
  if(curve)return scaled(curve(u),u)
  let p=shape(u)
  if(timed){
   while(segment<P.length-1&&L[segment]<u*length)segment++
   j=segment
   const l=Math.max(0,j-2),r=Math.min(P.length-1,j+1)
   const speed=(L[r]-L[l])/Math.max(1,m.times[r]-m.times[l])
   const avg=length/(m.times.at(-1)-m.times[0])
   p*=1+.085*clip((avg-speed)/(avg+.00001),-1,1)
  }
  while(tid<turns.length&&turns[tid].u<u-3*span)tid++
  for(let k=tid;k<turns.length&&turns[k].u<u+3*span;k++){
   const x=(u-turns[k].u)/span
   p*=1+turns[k].bend*(.16*Math.exp(-((x-.22)**2)/.38)-.095*Math.exp(-((x+.75)**2)/.39))
  }
  if(m.ending==='point')p*=clip((1-u)/.17)
  if(m.ending==='hold')p+=(.72-p)*clip((u-.82)/.15)
  return scaled(p,u)
 }
 return {sample,kind:curve?'curve':kind,length}
}
// Exact critically damped response to a step over dt. The brush releases
// faster than it compresses; time and distance are relative to the nib.
function response(s,target,dt,softness){
 if(!s){return {p:target,v:0}}
 const w=2/((target<s.p?.049:.084)+softness*(target<s.p?.11:.18))
 const h=Math.max(0,dt),err=s.p-target,c=s.v+w*err,e=Math.exp(-w*h)
 return {p:clip(target+(err+c*h)*e),v:(s.v-w*c*h)*e}
}
// The editor and offline player use a single filled outline, so overlapping
// contacts within one translucent stroke do not stack at segment joints.
const tools={
 // Relative footprint, pressure exponent, compliance.
 pastel:[1.12,.5,.11],charcoal:[1.22,.76,.17],hatching:[1,.68,.08],
 pointillism:[1.06,.45,.14],woodcut:[1.15,1.05,.06],wash:[1.28,.69,.54]
}
function paintRibbon(ctx,m,points=m.points,medium,mask){
 const b=m.width
 const path=!medium&&m.pathMode?penPath(m.points,b,m.pathMode,m.motion):null
 const profile=forceProfile(path?{...m,points:path.points}:m,{medium})
 const [size,exponent,softness]=tools[medium]||[1,.86,.43]
 let distance=0,state,prev=null
 ctx.save();ctx.globalAlpha=m.opacity??1;ctx.fillStyle=m.color;ctx.beginPath()
 function contact(x,y,ds,j,t){
  distance+=ds
  const u=clip(distance/profile.length),target=profile.sample(j,t,u)
  state=response(state,target,ds/b,softness)
  const p=state.p+(target-state.p)*(.25+.75*clip((u-.84)/.16)**2)
  const r=.5*b*size*p**exponent
  if(mask&&r>.01){
   // Colour stores pressure, alpha stores coverage. The opaque mask is
   // sampled by the paper, hatch, and dot passes, never shown as ink.
   mask.beginPath()
   mask.strokeStyle='rgb('+Math.round(p*255)+',0,0)'
   mask.lineWidth=2*r
   mask.moveTo(prev?.x??x,prev?.y??y);mask.lineTo(x,y);mask.stroke()
  }
  if(prev&&ds>0){
   const nx=-(y-prev.y)/ds,ny=(x-prev.x)/ds
   ctx.moveTo(prev.x-nx*prev.r,prev.y-ny*prev.r)
   ctx.lineTo(x-nx*r,y-ny*r);ctx.lineTo(x+nx*r,y+ny*r)
   ctx.lineTo(prev.x+nx*prev.r,prev.y+ny*prev.r);ctx.closePath()
  }
  if(r>0){ctx.moveTo(x+r,y);ctx.arc(x,y,r,0,2*Math.PI);ctx.closePath()}
  prev={x,y,r}
 }
 contact(points[0][0],points[0][1],0,1,0)
 for(let j=1;j<points.length;j++){
  const [x,y]=points[j-1],dx=points[j][0]-x,dy=points[j][1]-y,d=Math.hypot(dx,dy)
  const count=Math.min(4096,Math.max(1,Math.ceil(d/Math.max(.75,Math.min(b*.08,profile.length/32)))))
  const end=m.points[j],ratio=points===m.points||!end?1:clip(d/(Math.hypot(end[0]-x,end[1]-y)||1))
  if(path){
   // Evaluate a prefix against the FULL path, so a turn never shifts
   // backwards as the playback cursor passes the next anchor.
   const n=Math.max(count,Math.ceil(6*ratio))
   for(let k=1;k<=n;k++){
    const t=ratio*k/n,[px,py]=path.at(j,t)
    contact(px,py,Math.hypot(px-prev.x,py-prev.y),j,t)
   }
  }else for(let k=1;k<=count;k++)contact(x+dx*k/count,y+dy*k/count,d/count,j,ratio*k/count)
 }
 ctx.fill();ctx.restore()
 if(path)return [prev.x,prev.y]
}
const api={penPath,checkPathMode,forceProfile,response,validatePressureCurve,paintRibbon}
if(typeof module!=='undefined')module.exports=api
else root.InkForce=api
})(globalThis)
