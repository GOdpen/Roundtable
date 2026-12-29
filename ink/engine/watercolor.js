// A reduced brush / film / fibre model. Coordinates and reservoirs are relative,
// not calibrated millimetres or a numerical solution of the Navier-Stokes equations.
function washPaint(...args){
 const it=washPasses(...args)
 let r
 do{r=it.next()}while(!r.done)
 return r.value
}
function* washPasses(canvas,art,options={}){
 const {damp=.08,grain=1,spring=.48,steps=18}=options
 const W=canvas.width=art.w,H=canvas.height=art.h
 const scale=Math.min(1,Math.sqrt(1450000/(W*H)))
 const w=Math.max(1,Math.round(W*scale)),h=Math.max(1,Math.round(H*scale)),n=w*h
 const ctx=canvas.getContext('2d',{willReadFrequently:true})
 function surface(x,y){
  const c=document.createElement('canvas');c.width=x;c.height=y
  return c.getContext('2d',{willReadFrequently:true})
 }
 const film=surface(w,h),reduced=surface(w,h)
 film.scale(w/W,h/H)
 const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v)),mix=(a,b,t)=>a+(b-a)*t
 const randFor=seed=>()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296)
 const dense=art.strokes.length>1000
 const texture=randFor(121537),noise=Float32Array.from({length:65536},()=>texture()-.5)
 function field(x,y){
  const a=Math.floor(x),b=Math.floor(y),u=x-a,v=y-b,k=(b&255)*256,l=((b+1)&255)*256
  return mix(mix(noise[k+(a&255)],noise[k+((a+1)&255)],u),mix(noise[l+(a&255)],noise[l+((a+1)&255)],u),v)
 }
 const inkModel=options.medium==='ink'?xuanModel(art,options,ctx,film,field):null
 const carbon=inkModel?.detailed,wetBleed=carbon&&inkModel.mode==='bloom'
 const water=inkModel?.water??options.water??.62,sizing=inkModel?.sizing??options.sizing??.58
 // Bounded Hermite spine, arc-length pressure, and a time-aware two-reservoir tip.
 function brush(m,index){
  const curved=!!m.pressureCurve&&!m.pressure
  const path=options.medium==='ink'&&m.pathMode?InkForce.penPath(m.points,m.width,m.pathMode,m.motion??options.motion):null
  if(path)m={...m,points:path.points}
  const p=m.points,b=m.width,rnd=randFor(index*19939+672011),manual=curved||!!m.pressure||!dense
  const lengths=[0],tangent=[],dt=m.times
  let length=0
  for(let i=0;i<p.length;i++){
   const q=p[i],a=p[i-1]||q,z=p[i+1]||q
   if(i)lengths.push(length+=Math.hypot(q[0]-a[0],q[1]-a[1]))
   if(!path)tangent.push([(z[0]-a[0])*.5,(z[1]-a[1])*.5])
  }
  // Reserve fine accents for a separate dry pass over the settled wash.
  const finishing=!manual&&art.ends?.length>=4&&index>=art.ends[art.ends.length-2]
  if(inkModel&&!inkModel.detailed)m=inkModel.monochrome(m)
  const profile=manual&&globalThis.InkForce?InkForce.forceProfile(m,options):null
  let response=null
  const charge=inkModel?.detailed&&!m.rinse?inkModel.dip(m,index):null
  const start=charge?.water??m.water??(finishing?water*.36:water),load=m.load??1,drip=m.rinse===true
  let belly=.08+start*1.35,tip=start,pigment=load,drag=0,spread=0,lagX=0,lagY=0,pressure=0
  if(length<b*.26&&!charge&&!curved){
   const r=b*.5*(m.pressure?.[0]??1)
   for(const g of [ctx,film]){
    if(g===ctx&&drip)continue
    g.globalAlpha=clamp(m.opacity*(g===ctx?load*.86:start));g.fillStyle=g===ctx?m.color:'#ffffff'
    g.beginPath();g.ellipse(p[0][0],p[0][1],r,r*.94,0,0,Math.PI*2);g.fill()
   }
   return
  }
  const nodes=[],head=rnd(),tail=rnd()
  let ax=0,ay=0,prior=0
  function walk(emit){
   for(let j=1;j<p.length;j++){
   const a=p[j-1],z=p[j],dist=lengths[j]-lengths[j-1],T=tangent[j-1],U=tangent[j]
   const count=Math.min(1800,Math.max(manual?5:1,curved?Math.ceil(48*dist/(length||1)):0,Math.ceil(dist/Math.max(1,b*(manual?.064:.34)))))
   for(let k=j===1?0:1;k<=count;k++){
    const t=k/count,s=t*t*(3-2*t)
    const coord=d=>mix(a[d],z[d],s)+t*(1-t)*((1-t)*clamp(T[d],-dist,dist)-t*clamp(U[d],-dist,dist))
    if(path){
     const [x,y]=path.at(j,t)
     emit(x,y,j,t,s,dist,count)
    }else emit(coord(0),coord(1),j,t,s,dist,count)
   }
   }
  }
  // Measure the interpolated spine. A key at 0.5 stays halfway down the
  // stroke even when the input consists of two widely spaced points.
  let arc=0,travel=0
  if(curved||path){
   let px=p[0][0],py=p[0][1]
   walk((x,y)=>{arc+=Math.hypot(x-px,y-py);px=x;py=y})
  }
  walk((x,y,j,t,s,dist,count)=>{
    const dx=nodes.length?x-ax:p[j][0]-p[j-1][0],dy=nodes.length?y-ay:p[j][1]-p[j-1][1]
    const ds=nodes.length?Math.hypot(dx,dy):0
    travel+=ds
    const u=(curved||path)&&arc?clamp(travel/arc):(lengths[j-1]+dist*t)/(length||1)
    const angle=(dx||dy)?Math.atan2(dy,dx):prior,turn=1-Math.cos(angle-prior)
    const dsb=ds/b,time=dt&&nodes.length?(dt[j]-dt[j-1])/count/85:dsb
    const target=profile?profile.sample(j,t,u):m.pressure?mix(m.pressure[j-1],m.pressure[j],s):
     (manual?(.05+.91*Math.sin(Math.PI*u)**.65):1-.36*(1+head)*(1-u)**7-.48*(1+tail)*u**6)
    const relax=1-Math.exp(-(dsb+.5*time)/(.025+spring*.19))
    if(profile){
     response=InkForce.response(response,target,dt?.length ? .48*dsb+.52*time : dsb,spring)
     pressure=response.p
    }else pressure=nodes.length?mix(pressure,target,relax):target
    const release=clamp((u-.84)/.16)
    const force=profile?clamp(mix(pressure,target,.25+.75*release**2)):
     clamp(mix(pressure,target,.5)+(nodes.length?.12*turn:0))
    // Dwell increases contact, not a prescribed speed-to-flow law.
    const supply=Math.min(belly,(1-tip)*(1-Math.exp(-time*.45))*Math.min(1,belly*2))
    belly-=supply;tip+=supply
    const touched=(dsb*.72+Math.min(time,1.8)*.28)*force*(1.28-.55*sizing)
    tip=Math.max(0,tip-touched*(.051+.12*tip))
    pigment*=Math.exp(-touched*(.06+.035*tip))
    const strain=clamp((.56-tip)*1.75+.3*force+(nodes.length?.38*turn:0)-.08)
    spread=mix(spread,strain,1-Math.exp(-(.4*time+dsb)/(strain>spread?.37:1.6)))
    drag=path?0:mix(drag,force*spring*.32,relax)
    lagX=mix(lagX,Math.cos(angle)*drag,relax);lagY=mix(lagY,Math.sin(angle)*drag,relax)
    const radius=b*.5*Math.max(.004,force**.8)*(1+.09*spread)*(!manual?1.19:1)
    nodes.push({x:x-lagX*b,y:y-lagY*b,r:radius,tip,pigment,spread,u,force})
    ax=x;ay=y;prior=angle
  })
  if(options.onForce)options.onForce(index,nodes,profile?.kind)
  if(nodes.length<2)return
  for(let i=0;i<nodes.length;i++){
   const q=nodes[i],a=nodes[Math.max(0,i-1)],z=nodes[Math.min(nodes.length-1,i+1)]
   const ang=Math.atan2(z.y-a.y,z.x-a.x)
   q.nx=-Math.sin(ang);q.ny=Math.cos(ang)
  }
  if(charge){inkModel.write(m,index,nodes,charge);return}
  const end=nodes.at(-1),mid=nodes[nodes.length>>1]
  // Use an independent water map, so a clear stroke can rewet existing color.
  const col=m.color,ink=m.opacity*(finishing?.62:!manual?.77:.93)
  function ramp(g,liquid){
   const first=nodes[0],d=Math.hypot(end.x-first.x,end.y-first.y)
   function at(q){
    if(liquid)return 'rgba(255,255,255,'+clamp(q.tip*(.54+.46*q.force)*m.opacity)+')'
    const rgb=parseInt(col.slice(1),16),k=clamp(q.pigment*ink*(1.05-.16*q.tip))
    return 'rgba('+(rgb>>16)+','+((rgb>>8)&255)+','+(rgb&255)+','+k+')'
   }
   if(d<b*.65||!manual)return at(mid)
   const grad=g.createLinearGradient(first.x,first.y,end.x,end.y)
   const step=Math.max(1,Math.floor(nodes.length/12))
   for(let i=0;i<nodes.length;i+=step)grad.addColorStop(nodes[i].u,at(nodes[i]))
   grad.addColorStop(1,at(end));return grad
  }
  const paint=ramp(ctx,false),moisture=ramp(film,true)
  function ribbon(left,right,alpha,phase,tuft){
   const shape=new Path2D()
   for(let side=0;side<=1;side++)for(let j=0;j<nodes.length;j++){
    const q=nodes[side?nodes.length-1-j:j]
    const split=clamp(q.spread*1.28+.38*Math.sin(phase+q.u*9)+.16*Math.sin(phase*3.7+q.u*22)-.24)
    const gap=tuft?clamp(q.spread*5)*split*(.12+.82*(.5+.5*Math.sin(phase*1.27+q.u*7))):0
    const fray=.012*Math.sin(phase+q.u*24)+q.spread*(.047*Math.sin(q.u*11+phase)+.013*Math.sin(phase*4+q.u*68))
    const off=(mix(side?right:left,(left+right)*.5,gap)+fray)*q.r
    shape.lineTo(q.x+q.nx*off,q.y+q.ny*off)
   }
   shape.closePath()
   if(!drip){ctx.fillStyle=paint;ctx.globalAlpha=alpha;ctx.fill(shape)}
   if(!finishing&&start>0){film.fillStyle=moisture;film.globalAlpha=alpha;film.fill(shape)}
  }
  if(manual||!finishing&&b>12&&end.spread>.49){
   // Persistent tuft boundaries move together through a bend and separate
   // when the liquid bridge weakens. Fill the core only while the tip is wet.
   const count=manual?Math.min(32,Math.max(8,Math.round(b*.32))):6
   let a=-1
   for(let i=1;i<=count;i++){
    const z=i===count?1:-1+2*(i+rnd()*.88-.44)/count
    ribbon(a-.08/count,z+.08/count,.84+.16*rnd(),rnd()*6.28,true)
    a=z
   }
   if(start>.34)ribbon(-.98,.98,clamp((start-.34)*.82),.1,false)
   else ribbon(-.50,.14,.34,.1,false)
   if(manual)for(let j=0;j<9;j++){
    const r=(j%2?1:-1)*(.91+.17*rnd())
    ribbon(r,r+.008+rnd()*.021,.19+.36*rnd(),rnd()*6.28,true)
   }
  }else ribbon(-1,1,1,rnd()*6.28,false)
 }
 // A surface film, fibre saturation, mobile pigment and attached pigment.
 // Pairwise transfers are capped to 1/4 of a source cell per edge.
 const array=()=>new Float32Array(n)
 const wet=array(),fibre=array(),rough=array(),mass=[array(),array(),array()],fixed=[array(),array(),array()]
 const frontier=array(),wind=array(),change=[array(),array(),array()],soak=array(),base=[array(),array(),array()]
 const capacity=.72+.45*(1-sizing)
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const i=y*w+x
  rough[i]=clamp(.5+grain*(field(x*.41,y*.6)*.39+field(x*.077,y*.14)*.50+.22*(texture()-.5)))
  fibre[i]=damp*capacity*(.81+.28*rough[i])
  wet[i]=damp*damp*(.47+.36*rough[i])
 }
 const density=Float32Array.from({length:256},(_,k)=>-Math.log(inkModel?(k+2)/257:(k+14)/269))
 function introduce(){
  reduced.clearRect(0,0,w,h);reduced.drawImage(canvas,0,0,w,h)
  const pigment=reduced.getImageData(0,0,w,h).data,moist=film.getImageData(0,0,w,h).data
  for(let i=0;i<n;i++){
   const a=moist[4*i+3]/255
   wet[i]+=a*1.38
   for(let k=0;k<3;k++){
    const val=density[Math.round(255+(pigment[4*i+k]-255)*pigment[4*i+3]/255)]
    base[k][i]=val
    const carry=val*(inkModel?.detailed?(.018+(.29+.31*(1-sizing))*clamp(a+damp*.36)):(.08+.86*clamp(a+damp*.43)))
    mass[k][i]=carry;fixed[k][i]=val-carry
   }
  }
 }
 function advance(cycles){
  const wick=.013+.07*(1-sizing),rate=.045+.145*(1-sizing)
  const [r,g,b]=mass,[dr,dg,db]=change
  function exchange(i,j){
   const A=wet[i],B=wet[j],delta=A-B
   if(A+B<.00005)return
   const from=delta>0?i:j,to=delta>0?j:i
   const C=wet[from],D=wet[to],sat=fibre[to]/capacity
   const mobility=clamp(.12+.92*sat+1.8*D+.4*(1-sizing))
   const drive=Math.abs(delta)*(wetBleed?.202:(.018+.182*mobility)*(.51+.49*clamp(sat*2+D*9)))
   const permeability=inkModel?(.12+rough[to]*1.54+(i+1===j?.10:0))*(1-.55*sizing):1
   const q=Math.min(.207*C,drive*(.68+.60*rough[to])*permeability)
   // A pinned wet boundary loses water faster. Mobile pigment moves to it
   // from the interior without crossing a completely dry edge.
   const rim=Math.max(0,frontier[to]-frontier[from])
   const outward=.155*rim*clamp(D*5)*clamp(C*2.5)
   const diffusion=carbon?Math.min(.115,(C+D)*.055)*(.28+rough[to])*(1-sizing):0
   const mixing=Math.min(.13,diffusion+Math.min(.043,Math.min(C,D)*.055)*(.35+.65*mobility))
   const flow=Math.min(.249-mixing,q/(C+.012)+outward)
   wind[from]-=q;wind[to]+=q
   const red=flow*r[from]+mixing*(r[from]-r[to])
   const green=flow*g[from]+mixing*(g[from]-g[to])
   const blue=flow*b[from]+mixing*(b[from]-b[to])
   dr[from]-=red;dr[to]+=red;dg[from]-=green;dg[to]+=green;db[from]-=blue;db[to]+=blue
   const flux=(fibre[i]-fibre[j])*wick
   soak[i]-=flux;soak[j]+=flux
  }
  for(let t=0;t<cycles;t++){
   for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=y*w+x
    if(wet[i]<.002){frontier[i]=0;continue}
    const low=Math.min(x?wet[i-1]:1,x+1<w?wet[i+1]:1,y?wet[i-w]:1,y+1<h?wet[i+w]:1)
    frontier[i]=clamp((wet[i]-low)*3.5)*clamp(1.25-fibre[i])
   }
   for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=y*w+x
    if(x+1<w)exchange(i,i+1)
    if(y+1<h)exchange(i,i+w)
   }
   for(let i=0;i<n;i++){
    const influx=wind[i],C=Math.max(0,wet[i]+influx)
    const f=Math.max(0,fibre[i]+soak[i]),sink=Math.min(C,rate*Math.max(0,capacity-f)*(.67+rough[i]*.65)*Math.sqrt(C))
    const pin=clamp((influx+.0001)/(C+.01)+frontier[i]*.83)*clamp(1.22-f)
    wet[i]=Math.max(0,C-sink-(wetBleed?.006:.018)-.025*pin)
    fibre[i]=Math.max(0,f+sink-.003)
    const bind=clamp(.012+sink/(C+.008)*.74+pin*.38+.048*rough[i]+(wet[i]<.005?.88:0))
    for(let k=0;k<3;k++){
     const mobile=mass[k][i]+change[k][i]
     const transfer=inkModel?bind*mobile*(wetBleed?.58:1)/(1+.38*fixed[k][i]):bind*mobile
     mass[k][i]=mobile-transfer;fixed[k][i]+=transfer;change[k][i]=0
    }
    wind[i]=0;soak[i]=0
   }
  }
 }
 let applied=0
 const dryPass=[]
 for(let j=0;j<art.strokes.length;j++){
  const m=art.strokes[j]
  if(m.rinse)continue
  if(dense&&!m.pressure&&!m.pressureCurve&&art.ends?.length>=4&&j>=art.ends[art.ends.length-2])dryPass.push(j)
  else {brush(m,j);if(++applied%8===0)yield [applied,"湿笔铺色"]}
 }
 if(inkModel?.detailed)inkModel.commit()
 yield [applied,"纸面吸水与扩散",true]
 introduce()
 const washes=art.strokes.filter(m=>m.rinse)
 if(washes.length){
  advance(Math.floor(steps*.42))
  film.clearRect(0,0,W,H)
  washes.forEach((m,i)=>brush(m,i+art.strokes.length))
  applied+=washes.length
  yield [applied,"洗染与扩散",true]
  const extra=film.getImageData(0,0,w,h).data
  for(let i=0;i<n;i++){
   const add=extra[4*i+3]/255
   wet[i]+=add*2.3
   for(let k=0;k<3;k++){
    const lift=fixed[k][i]*add*.84*clamp(.74+fibre[i])
    fixed[k][i]-=lift;mass[k][i]+=lift
   }
  }
  advance(steps-Math.floor(steps*.42))
 }else advance(wetBleed&&options.steps==null?30:steps)
 yield [applied,"纸纤维与显色",true]
 const transparent=options.layer ? options.layer.getContext('2d') : null
 const layer=transparent?.createImageData(W,H)
 const img=ctx.getImageData(0,0,W,H),d=img.data,paper=[253,249,238]
 // Add only the transported optical-density delta to the full resolution stroke.
 for(let k=0;k<3;k++)for(let i=0;i<n;i++)mass[k][i]+=fixed[k][i]-base[k][i]
 for(let y=0;y<H;y++)for(let x=0;x<W;x++){
  const i=(y*W+x)*4,px=clamp((x+.5)*w/W-.5,0,w-1),py=clamp((y+.5)*h/H-.5,0,h-1)
  const X=Math.floor(px),Y=Math.floor(py),a=Y*w+X,b=X+1<w?a+1:a,c=Y+1<h?a+w:a,e=c+b-a
  const u=px-X,v=py-Y,relief=grain*(field(x*.42,y*.64)*.53+field(x*.097,y*.16)*.35+(texture()-.5)*.34)
  const local=field(px*.04,py*.04)*.19+field(px*.013,py*.013)*.14
  let peak=0
  for(let k=0;k<3;k++){
   const channel=mass[k],offset=mix(mix(channel[a],channel[b],u),mix(channel[c],channel[e],u),v)
   const amount=density[Math.round(255+(d[i+k]-255)*d[i+3]/255)]
   const contact=inkModel?1:1-clamp((.30-water)*4)*clamp((relief-.08)*3.8)
   const optical=Math.max(0,amount+offset)*(inkModel?(1.03+local*.54+relief*.16+.009*k):(.84+local+.23*relief+.016*k))*contact
   const transmission=Math.exp(-optical)
   if(layer){layer.data[i+k]=255*transmission;peak=Math.max(peak,1-transmission)}
   d[i+k]=paper[k]*transmission+relief*11
  }
  if(layer){
   // Recover a straight-alpha pigment layer independently from paper grain.
   const alpha=inkModel?clamp(peak):clamp(Math.max(peak,d[i+3]/255*.92))
   layer.data[i+3]=255*alpha
   for(let k=0;k<3;k++)layer.data[i+k]=alpha?255-(255-layer.data[i+k])/alpha:0
  }
  d[i+3]=255
 }
 ctx.putImageData(img,0,0)
 for(const j of dryPass){brush(art.strokes[j],j);if(++applied%16===0)yield [applied,"干笔收尾"]}
 ctx.globalAlpha=1
 if(layer)transparent.putImageData(layer,0,0)
 if(options.audit){
  const total=a=>a.reduce((x,y)=>x+y,0)
  return {balance:mass.map((m,k)=>total(m)/Math.max(1,total(base[k]))),film:total(wet),fibre:total(fibre)}
 }
}
