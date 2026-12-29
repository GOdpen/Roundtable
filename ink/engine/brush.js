// Pressure brush v2. Input x,y[,pressure 0..1, time in ms]. Output: DragonInk lines.
(function(root){
'use strict'
const clamp=(x,a=0,b=1)=>Math.min(b,Math.max(a,x)), mix=(a,b,t)=>a+(b-a)*t
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])
const round=x=>Math.round(x*100)/100
function brush(points,opts={}){
 const {width=24,color='#232134',opacity=1,dry=.36,grain=.08,angle=-.65,flex=.43}=opts
 if(!Array.isArray(points)||!points.length||!Number.isFinite(width)||width<=0||
    ![opacity,dry,grain,angle,flex].every(Number.isFinite))throw Error('笔画参数无效')
 let seed=opts.seed??1
 const rand=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296)
 const dynamics=typeof module!=='undefined'?require('./force.js'):root.InkForce
 const mode=opts.pathMode??'legacy'
 if(mode!=='legacy')dynamics.checkPathMode(mode)
 let P=[]
 for(const p of points){
  if(!Array.isArray(p)||!Number.isFinite(p[0])||!Number.isFinite(p[1])||
    (p[2]!=null&&!Number.isFinite(p[2]))||(p[3]!=null&&!Number.isFinite(p[3])))throw Error('无效坐标或压力')
  if(!P.length||dist(P.at(-1),p)>.025)P.push(p)
 }
 const out=[]
 function add(xy,w,alpha=1){
  if(w<.08||alpha<=0)return
  out.push({kind:'line',color,width:round(w),opacity:clamp(round(alpha*opacity)),points:xy.map(p=>p.map(round))})
 }
 if(P.length===1){add([P[0].slice(0,2)],width*clamp(P[0][2]??.54,.06,1));return out}
 const pathPlan=mode!=='legacy'?dynamics.penPath(P,width,mode,opts.motion):null
 if(pathPlan)P=pathPlan.points
 // Bounded Hermite tangents prevent a long incoming stroke from overshooting a short hook.
 const T=pathPlan?null:P.map((p,i)=>{
  const a=P[i-1]||p,b=P[i+1]||p
  const l=dist(a,p)||dist(p,b),r=dist(p,b)||l
  return [0,1].map(j=>((p[j]-a[j])/l+(b[j]-p[j])/r)*Math.min(l,r)*.5)
 })
 const nodes=[],lengths=[0],step=clamp(width*.065,.8,5)
 let L=0
 for(let i=0;i<P.length-1;i++){
  const a=P[i],b=P[i+1],n=Math.max(4,Math.ceil(dist(a,b)/step*1.6))
  for(let j=i?1:0;j<=n;j++){
   const t=j/n,h=t*t*(3-2*t)
   let q=pathPlan?pathPlan.at(i+1,t):[0,1].map(k=>mix(a[k],b[k],h)+t*(1-t)*((1-t)*T[i][k]-t*T[i+1][k]))
   q.push(a[2]!=null&&b[2]!=null?mix(a[2],b[2],mix(t,h,.55)):null,
    a[3]!=null&&b[3]!=null?mix(a[3],b[3],t):null)
   if(nodes.length){L+=dist(nodes.at(-1),q);lengths.push(L)}
   nodes.push(q)
  }
 }
 const simulated=dynamics&&P.every(q=>q[2]==null)?dynamics.forceProfile({
  points:P,width,times:P.map(q=>q[3]),motion:opts.motion,ending:opts.ending,
  pressureGain:opts.pressureGain,attack:opts.attack,release:opts.release,pressureCurve:opts.pressureCurve
 },{medium:opts.medium}):null
 const N=Math.max(simulated?.kind==='curve'?32:4,Math.ceil(L/step)),S=[]
 let j=1
 for(let i=0;i<=N;i++){
  const s=L*i/N
  while(j<nodes.length-1&&lengths[j]<s)j++
  const t=clamp((s-lengths[j-1])/(lengths[j]-lengths[j-1]||1))
  S.push(nodes[j].map((v,k)=>v==null||nodes[j-1][k]==null?null:mix(nodes[j-1][k],v,t)))
 }
 // Smooth velocity over a nib-sized window. At a turn the bundle presses, then springs back.
 const span=Math.max(1,Math.round(width*.27*N/L)),texture=clamp(grain),dryness=clamp(dry)
 const path=[]
 let retouch=null
 let pressure=0,drag=0,noise=0,prevNormal,phase=rand()*6.28
 for(let i=0;i<=N;i++){
  const q=S[i],a=S[Math.max(0,i-span)],b=S[Math.min(N,i+span)]
  const u=i/N,d=L*u,theta=Math.atan2(b[1]-a[1],b[0]-a[0])
  const bend=clamp(1-dist(a,b)/(dist(a,q)+dist(q,b)||1))
  const v=a[3]!=null&&b[3]>a[3]?clamp(dist(a,b)/(b[3]-a[3])/(width*.08)):0.43
  const auto=(.94-.49*v+.35*bend)*Math.pow(Math.min(1,d/Math.min(L*.22,width*.56),(L-d)/Math.min(L*.42,width*1.06)),.73)
  const target=clamp(q[2]!=null?q[2]*(opts.pressureGain??1):simulated?simulated.sample(1,0,u):auto)
  const k=1-Math.exp(-(L/N)/(width*(.024+clamp(flex)*(target>pressure?.24:.13))))
  if(simulated){retouch=dynamics.response(retouch,target,(L/N)/width,clamp(flex));pressure=retouch.p}
  else pressure=i?mix(pressure,target,k):target
  if(i>N*.8)pressure=mix(pressure,target,((u-.8)*5)**2)
  noise=.82*noise+(rand()-.5)*.56
  const p=clamp(.68*pressure+.32*target)
  let nx=-Math.sin(theta),ny=Math.cos(theta)
  if(prevNormal&&prevNormal[0]*nx+prevNormal[1]*ny<0){nx=-nx;ny=-ny}
  prevNormal=[nx,ny]
  const across=Math.cos(theta-angle)
  const w=width*(.012+.988*p**.9)*(.62+.38*Math.sqrt(Math.max(0,1-.97*across*across)))*(1+texture*noise)
  drag=pathPlan?0:mix(drag,clamp(flex)*w*(.075+.1*v),.48)
  path.push({x:q[0]-Math.cos(theta)*drag,y:q[1]-Math.sin(theta)*drag,w,nx,ny,force:p,
   dry:dryness*(.4+.75*u+.36*v)*(1-bend)*clamp(w/4),u})
 }
 // Uneven tufts share a spine. Long correlated gaps create broken ink under fast, dry movement.
 // Oil simulates the individual bristles later. When the nib has no gaps
 // or grain only the two outer bands affect its spine. Consume the four
 // inner bands' random draws to keep the original last edge bit-for-bit.
 if(dryness===0&&texture===0){
  function nextFrequency(){rand();rand();const freq=5+rand()*8;rand();return freq}
  const f0=nextFrequency()
  for(let i=0;i<4*(4+path.length);i++)rand()
  const f5=nextFrequency()
  let last,lo,hi
  for(let i=0;i<=N;i++){
   const q=path[i],t=q.u
   const left=-.5+(Math.sin(f0*t+phase)*.023+.012*Math.sin(t*55))
   const right=.5+(Math.sin(f5*t+phase+5)*.023+.012*Math.sin(t*55+5))
   const center=(left+right)*.5
   const point=[q.x+q.nx*q.w*center,q.y+q.ny*q.w*center]
   if(i){
    const before=out.length
    add([last,point],(path[i-1].w+q.w)/2*(hi-lo))
    if(opts.medium==='oil'&&out.length>before)out[before].force=.5*(path[i-1].force+q.force)
   }
   last=point;lo=left;hi=right
  }
  return out
 }
 const bands=[-.5,-.37,-.12,.22,.42,.5],runs=[]
 for(let m=0;m<bands.length;m++){
  const center=.18+.72*rand(),bias=rand(),freq=5+rand()*8,lag=rand()*6.283
  runs.push(path.map((q,i)=>{
   const t=q.u,oomph=Math.exp(-((t-center)**2)/(.008+.026*bias))
   const wander=Math.sin(freq*t+phase+m)*.023+texture*.29*Math.sin(t*31+lag)+.012*Math.sin(t*55+m)
   const gap=(m===0||m===5)?0:clamp((q.dry*(.12+oomph+.25*Math.sin(t*33+lag)+.11*Math.sin(t*94+m)+.10*rand())-.27)*.098,0,.071)
   return {r:bands[m]+wander,gap}
  }))
 }
 const at=(i,r)=>{const {x,y,nx,ny,w}=path[i];return [x+r*nx*w,y+r*ny*w]}
 for(let i=0;i<N;i++){
  const w=(path[i].w+path[i+1].w)/2
  for(let a=0;a<5;){
   let b=a+1
   while(b<5&&runs[b][i].gap*w<.35)b++
   const m=k=>(runs[a][k].r+runs[b][k].r+(runs[a][k].gap-runs[b][k].gap)*.5)*.5
   const breadth=runs[b][i].r-runs[a][i].r-(runs[a][i].gap+runs[b][i].gap)*.5
   const before=out.length
   add([at(i,m(i)),at(i+1,m(i+1))],w*breadth)
   if(opts.medium==='oil'&&out.length>before)out[before].force=.5*(path[i].force+path[i+1].force)
   a=b
  }
 }
 if(texture>0)for(const sign of [-1,1])for(let k=0;k<5;k++){
  let r=.457+rand()*.08,run=[]
  const weight=clamp(width*(.009+.023*rand()),.32,2.4),alpha=.31+rand()*.62
  for(let i=0;i<=N;i++){
   const q=path[i]
   r=mix(r,.5,.09)+(rand()-.5)*texture*.53
   if(q.w>weight*2&&rand()<.965)run.push(at(i,sign*r))
   else{if(run.length>2)add(run,weight,alpha);run=[]}
  }
  if(run.length>2)add(run,weight,alpha)
 }
 return out
}
if(typeof module!=='undefined')module.exports=brush
else root.pressureV2=brush
})(globalThis)
