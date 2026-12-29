// Offline, deterministic pigment renderer. Inputs are DragonInk marks only.
// 2026-12-29: track actual pigment coverage for independent transparent layers.
function oil(canvas,art,{relief=1,grain=1,flex=.32,incremental=false,coverage=null}={}){
 const makeBrush=typeof module==='object'&&module.exports?require('../PosterInk/brush.js'):pressureV2
 const W=canvas.width=art.w,H=canvas.height=art.h,N=W*H,ctx=canvas.getContext('2d',{alpha:false})
 // One pixel may be touched by several bristles of the same stroke.
 const pic=ctx.createImageData(W,H),data=pic.data,paint=new Uint8ClampedArray(N*4),z=new Float32Array(N),tag=new Uint32Array(N)
 // Static exports only call show once. Allocate the tile map for a persistent
 // surface (preview or video) only, and shade the entire first frame.
 const cols=Math.ceil(W/16),rows=Math.ceil(H/16)
 const dirty=incremental?new Uint8Array(cols*rows):null
 let first=true,changed=0
 const tufts=new Float32Array(128),banks=[]
 let s=615674,rand=()=>((s=Math.imul(s,1664525)+1013904223>>>0)/4294967296)
 let wave=(x)=>Math.cos(x*6.28318)
 const warp=Float32Array.from({length:W},(_,i)=>wave(i/5.12+.07*Math.sin(i/21))*.09)
 const weft=Float32Array.from({length:H},(_,i)=>wave(i/4.36+.05*Math.sin(i/17))*.075)
 for(let i=0;i<N;i++){
 let y=Math.floor(i/W),x=i%W,q=warp[x]+weft[y]+.05*((x/5.12+y/4.36)%2<1?1:-1)+(rand()-.5)*.15
 paint[i*4]=173+q*90;paint[i*4+1]=152+q*90;paint[i*4+2]=111+q*90;data[4*i+3]=255;z[i]=q
 }
 let count=0,layer=0
 function apply(){
 let mark=art.strokes[count++],{points:P,width:b,color}=mark
 // Keep the historical length of an explicit dot local to the renderer.
 // Never extend a recorded point in the project or change its time/pressure.
 const single=P.length===1
 if(single)P=[P[0],[P[0][0]+Math.max(.1,.2*b),P[0][1]]]
 let idx=count
 while(idx>art.ends[layer])layer++
 let R=parseInt(color.slice(1,3),16),G=parseInt(color.slice(3,5),16),B=parseInt(color.slice(5,7),16)
 let angle=Math.atan2(P.at(-1)[1]-P[0][1],P.at(-1)[0]-P[0][0])+1.57+rand()-.5
 const controlled=!!(mark.pressure||mark.pressureCurve||mark.motion||mark.ending||
  mark.attack!=null||mark.release!=null||mark.pressureGain!=null||mark.load!=null)
 if(mark.load===0)return
 let tail=rand(),head=rand(),p=P.map(([x,y],j)=>{
 if(controlled)return [x,y,mark.pressure?.[single?0:j],single&&j&&mark.times?mark.times[0]+10:mark.times?.[j]]
 let t=j/(P.length-1)
 return [x,y,.96-(.37*head+.12)*Math.exp(-t*14)-(.53*tail+.14)*Math.exp((t-1)*9)+.10*(rand()-.5)]
 })
 const brush={seed:idx,width:b*1.09,grain:0,dry:0,angle,flex}
 if(controlled)Object.assign(brush,{medium:'oil',pressureCurve:mark.pressureCurve,motion:mark.motion,
  ending:mark.ending,pressureGain:mark.pressureGain,attack:mark.attack,release:mark.release})
 let lines=makeBrush(p,brush)
 if(!lines.length)return
 const L=lines.length,br=Math.max(12,Math.ceil(b*2.3)),edge=br-1
 let light=[],ridge=[],load=[],offset=[],drift=[],hue=[]
 let ph=rand()*6.28,ph2=rand()*6.28,ph3=rand()*6.28,c=0,ink=0,kick=(rand()-.5)*.42
 const thick=(.53+.89*rand())*(layer<1?.58:1),rough=(.55+.5*rand())*grain,magnitude=Math.min(1,.44+(G+R+B)/450)
 for(let m=0;m<br;m++){
 let u=m/edge-.5,a=Math.abs(u*2),v=u*b,q=rand()-.5
 c=.5*c+q;ink=.76*ink+.4*(rand()-.5)
 let h=.12*Math.sin(v*1.46+ph)+.10*Math.sin(v*2.95+ph2)+.18*c
 light.push(rough*(c*15+ink*33+5*Math.sin(v*.72+ph3))*magnitude)
 ridge.push(thick*(.17+.29*(1-a*a)+h+.36*Math.exp(-((a-.81)**2)/.014)))
 hue.push(ink*16)
 load.push(Math.max(.015,Math.min(1,1.09+.34*c-.50*(a**6)-Math.max(0,-ink-.20)*2.25)))
 offset.push((kick*u+.093*c+.095*ink+.035*q)*b)
 drift.push(.04*ink)
 }
 const opacity=mark.opacity
 let phase=rand()*6.283,charge=mark.load??1
 // Correlated, irregular tufts. Use a local generator so the reservoir
 // never consumes the canvas weave's random sequence.
 let bundle=idx*9301+49297
 let depleted=false
 function streak(x){
  const i=Math.floor(x),f=x-i
  return tufts[i&127]+(tufts[(i+1)&127]-tufts[i&127])*f*f*(3-2*f)
 }
 for(let j=0;j<L;j++){
 let line=lines[j],[[x,y],end]=line.points
 // Near-coincident coordinates can collapse to one contact in the nib.
 // Rasterize its round footprint at the original centre, without moving a tip.
 const dab=!end
 let dx=dab?line.width:end[0]-x,dy=dab?0:end[1]-y,d=Math.hypot(dx,dy)||.0001,cs=dx/d,sn=dy/d
 const steps=Math.ceil(d*1.31),dw=(lines[j+1]?.width||line.width)-line.width
 const force=line.force??1,df=(lines[j+1]?.force??force)-force
 for(let k=0;k<steps;k++){
 const t=dab?(k+.5)/steps:k/steps,u=(j+t)/L,sz=dab?line.width*Math.sqrt(4*t*(1-t)):line.width+dw*t
 // A raised bundle carries less paint. Keep the same tuft positions and
 // pigment state as it opens again, including through changes of pressure.
 const pressure=controlled?force+df*t:1
 const contact=controlled?Math.min(1,sz/b):1
 if(controlled&&!dab)charge*=Math.exp(-d/steps/b*(.009+.042*pressure))
 const dry=controlled?Math.min(1,Math.max(0,(.74-charge)*1.8)):0
 if(dry&&!depleted){
  for(let a=0;a<tufts.length;a++)tufts[a]=((bundle=Math.imul(bundle,1664525)+1013904223>>>0)/2147483648)-1
  depleted=true
 }
 let cx=x+dx*(dab?t-.5:t),cy=y+dy*t
 let skew=.014*Math.sin(phase+u*17)+.010*Math.sin(phase+u*29)
 let span=sz*(1+.018*Math.sin(ph3+u*22)),M=Math.ceil(span*1.37)
 // A fixed sampling width has the same cross-section for every contact.
 const section=controlled&&M<=512?(banks[M]??=Float64Array.from({length:M+1},(_,m)=>
  Math.exp(-((Math.abs(m/M-.5)-.41)**2)/.004))):null
 const shine=2.5*Math.sin(u*10+ph2)
 let x0=cx+cs*b*(.21*head*(1-u)**5-.19*tail*u**6),y0=cy+sn*b*(.21*head*(1-u)**5-.19*tail*u**6)
 if(dab){x0=cx;y0=cy}
 for(let m=0;m<=M;m++){
 let v=m/M-.5,a=Math.round((v+.5)*edge),track=(v+skew+drift[a]*u)*span
 let shift=dab?0:(offset[a]-.25*b*v*v*(1-2*u))*contact
 let X=Math.round(x0-sn*track+cs*shift),Y=Math.round(y0+cs*track+sn*shift)
 if(X<0||X>=W||Y<0||Y>=H)continue
 let i=Y*W+X;if(tag[i]===idx)continue
 tag[i]=idx
 if(dirty){
  const tile=(Y>>4)*cols+(X>>4)
  if(!dirty[tile]){dirty[tile]=1;changed++}
 }
 let tooth=warp[X]+weft[Y],noise=rand()-.5
 let alpha=Math.min(1,Math.max(0,load[a]+.1+noise*.26+tooth*.6-Math.max(0,u-.68)*.67))*opacity
 let deposit=ridge[a]
 if(controlled){
  // A depleted brush skips canvas valleys. Pressing harder restores
  // coverage, while pushing the thickest paint towards the two edges.
  // Keep gaps aligned to the same bundle as it travels. A thin charge
  // breaks into streaks before the whole stroke becomes transparent.
  const tuft=dry?(.39*(load[a]-.87)+.19*streak(11+v*19+u*.6)
    +.18*streak(44+v*44-u*.83)+.09*streak(88+v*87+u*1.47)
    +.08*streak(105+u*20+v*7)):0
  const bite=charge*(.54+.56*pressure)+.21*pressure+.32*tooth+.14*noise+dry*(tuft-.16)
  alpha*=Math.min(1,Math.max(0,(bite-.12)*(2.2+3.1*dry)))*Math.min(1,charge*8)*(.52+.48*Math.sqrt(charge))
  const bank=section?section[m]:Math.exp(-((Math.abs(v)-.41)**2)/.004)
  deposit*=charge*(.46+.54*contact)*(1+pressure*(.68*bank-.22))
 }
 let val=light[a]+noise*6+tooth*14+shine,col=hue[a]
 let l=i*4
 if(coverage)coverage[i]+=alpha*(255-coverage[i])
 paint[l]+=alpha*(R+val-col*.55-paint[l])
 paint[l+1]+=alpha*(G+val-paint[l+1])
 paint[l+2]+=alpha*(B+val+col-paint[l+2])
 z[i]+=alpha*(deposit+noise*.064+tooth*.19-z[i]*.54)
 }
 }
 }
 }
 function shade(begin,end){
 for(let i=begin;i<end;i++){
 let a=z[i],horizontal=i?z[i-1]:a,vertical=i>=W?z[i-W]:a
 let slope=(a-horizontal)*.56+(a-vertical)*.92
 let k=i*4,gloss=Math.min(48,Math.max(-41,relief*(46*slope+Math.max(0,slope-.19)*18)))
 data[k]=paint[k]+gloss;data[k+1]=paint[k+1]+gloss;data[k+2]=paint[k+2]+gloss*1.02
 }
 }
 function show(full=false){
  if(!dirty||first||full||changed>.64*dirty.length){
   shade(0,N)
   ctx.putImageData(pic,0,0)
  }else if(changed){
   let left=W,right=0,top=H,bottom=0
   for(let row=0;row<rows;row++){
    for(let x=0;x<cols;x++){
     if(!dirty[row*cols+x])continue
     const x0=x*16,y0=row*16
     while(x+1<cols&&dirty[row*cols+x+1])x++
     // A change in z[i] also affects i+1 and i+W. Keep the original
     // flattened row seam, including the first pixel on the following row.
     const x1=Math.min(W,(x+1)*16),y1=Math.min(H,y0+16)
     for(let y=y0;y<y1;y++)shade(y*W+x0,Math.min(N,y*W+x1+1))
     if(y1<H)shade(y1*W+x0,y1*W+x1)
     left=Math.min(left,x1===W?0:x0);right=Math.max(right,Math.min(W,x1+1))
     top=Math.min(top,y0);bottom=Math.max(bottom,Math.min(H,y1+1))
    }
   }
   ctx.putImageData(pic,0,0,left,top,right-left,bottom-top)
  }
  if(dirty){dirty.fill(0);changed=0}
  first=false
 }
 // The caller snapshots these views synchronously at a completed stroke.
 // Warp and weft are deterministic. Old pixel tags cannot match future ids.
 function state(){return {count,layer,seed:s,paint,z}}
 function restore(q){
  if(count||!Number.isInteger(q.count)||q.count<1||q.count>art.strokes.length||
     q.layer!==art.ends.findIndex(end=>end>=q.count)||q.seed!==(q.seed>>>0)||
     !(q.paint instanceof Uint8ClampedArray)||!(q.z instanceof Float32Array)||
     q.paint.length!==paint.length||q.z.length!==z.length)throw Error('无效油画缓存')
  paint.set(q.paint);z.set(q.z);count=q.count;layer=q.layer;s=q.seed;first=true
 }
 return {apply,show,state,restore,get count(){return count}}
}
if(typeof module==='object'&&module.exports)module.exports=oil
