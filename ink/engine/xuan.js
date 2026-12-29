// Chinese carbon ink on paper. These are relative artist controls, not
// measured constants for a brand of ink. Keep the brush charge across lifts.
function xuanModel(art,options,ctx,film,field){
 const styles={
  running:[.78,.93,.46,.48,.45],rich:[.78,1,.95,.68,.25],
  pale:[.82,.215,.115,.52,.29],dry:[.23,.97,.74,.41,.41],
  bloom:[.99,1,.72,.14,.31],tip:[.85,.96,.11,.44,.42]
 }
 const mode=options.inkStyle??'running',preset=styles[mode]
 const water=options.water??preset[0],strength=options.strength??preset[1]
 const core=options.bellyInk??(options.strength==null?preset[2]:strength*preset[2]/preset[1])
 const sizing=options.sizing??preset[3],depletion=options.depletion??preset[4]
 const clamp=(v,a=0,b=1)=>Math.min(b,Math.max(a,v)),mix=(a,b,u)=>a+(b-a)*u
 const W=art.w,H=art.h,n=W*H
 const detailed=art.strokes.length<=1000
 // The high-resolution footprints store optical depth, not screen gray.
 const depth=detailed?new Float32Array(n):null,wet=detailed?new Float32Array(n):null
 const reload=new Set(options.reload??[])
 let left=1,spent=0,sequence=0
 function dip(m,i){
  const refill=i===0||(options.reload?reload.has(i+1):left<(mode==='running'?.28:.48)||mode==='tip'||mode==='bloom'||mode==='rich'||mode==='dry')
  if(refill){left=1;spent=0;sequence++}
  const initial=left,used=spent
  // A custom curve spends ink as the bundle opens. Integrate after
  // spring response rather than estimating from the two endpoints.
  if(m.pressureCurve&&!m.pressure)return {water:(m.water??water)*initial,initial,used,refill,stroke:sequence,integrate:true}
  const b=m.width
  let length=0
  for(let j=1;j<m.points.length;j++){
   const p=m.points[j-1],q=m.points[j]
   length+=Math.hypot(p[0]-q[0],p[1]-q[1])*(m.pressure?(.14+.43*(m.pressure[j]+m.pressure[j-1])):.78)
  }
  const cost=depletion*(.045+.075*length/b)*Math.min(1.4,m.pressureGain??options.pressureGain??1)
  if(m.opacity>0&&!m.rinse){left*=Math.exp(-cost);spent+=cost}
  return {water:(m.water??water)*initial,initial,used,cost,refill,stroke:sequence}
 }
 // Deposit an irregular bundle. Closest contact wins inside a stroke;
 // overlaps between separate strokes add optical density (dry glazing).
 function write(m,id,nodes,charge){
  if(charge.integrate){
   let cost=0
   nodes[0].inkUse=0
   for(let i=1;i<nodes.length;i++){
    const a=nodes[i-1],b=nodes[i],ds=Math.hypot(b.x-a.x,b.y-a.y)
    cost+=depletion*(.045*(b.u-a.u)+.075*ds/m.width*(.14+.43*(a.force+b.force)))
    b.inkUse=cost
   }
   if(m.opacity>0&&!m.rinse){left*=Math.exp(-cost);spent+=cost}
  }
  let minX=W,minY=H,maxX=0,maxY=0
  for(const q of nodes){
   minX=Math.min(minX,q.x-1.27*q.r-3);minY=Math.min(minY,q.y-1.27*q.r-3)
   maxX=Math.max(maxX,q.x+1.27*q.r+3);maxY=Math.max(maxY,q.y+1.27*q.r+3)
  }
  minX=clamp(Math.floor(minX),0,W);minY=clamp(Math.floor(minY),0,H)
  maxX=clamp(Math.ceil(maxX),0,W);maxY=clamp(Math.ceil(maxY),0,H)
  const w=maxX-minX,h=maxY-minY
  if(w<=0||h<=0)return
  const dist=new Float32Array(w*h).fill(2),coord=new Float32Array(w*h),along=new Float32Array(w*h)
  const phase=id*13.15+.31
  for(let j=1;j<nodes.length;j++){
   const a=nodes[j-1],b=nodes[j],dx=b.x-a.x,dy=b.y-a.y,l2=dx*dx+dy*dy
   const pad=1.24*Math.max(a.r,b.r)+2
   const x0=Math.max(minX,Math.floor(Math.min(a.x,b.x)-pad)),x1=Math.min(maxX,Math.ceil(Math.max(a.x,b.x)+pad))
   const y0=Math.max(minY,Math.floor(Math.min(a.y,b.y)-pad)),y1=Math.min(maxY,Math.ceil(Math.max(a.y,b.y)+pad))
   for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){
    const i=(y-minY)*w+x-minX
    const t=clamp(((x-a.x)*dx+(y-a.y)*dy)/(l2||1))
    const ex=x-a.x-t*dx,ey=y-a.y-t*dy
    const r=Math.max(.27,mix(a.r,b.r,t))
    const q=(ex*ex+ey*ey)/(r*r)
    if(q>=dist[i])continue
    dist[i]=q;along[i]=j-1+t
    coord[i]=(ex*mix(a.nx,b.nx,t)+ey*mix(a.ny,b.ny,t))/r
   }
  }
  const base=(m.load??1)*m.opacity,tipInk=strength
  for(let y=minY;y<maxY;y++)for(let x=minX;x<maxX;x++){
   const j=(y-minY)*w+x-minX,i=y*W+x
   if(dist[j]>1.57)continue
   const pos=along[j],a=nodes[Math.floor(pos)],b=nodes[Math.min(nodes.length-1,Math.floor(pos)+1)]
   const t=pos%1,u=mix(a.u,b.u,t),v=coord[j],r=mix(a.r,b.r,t)
   const p=mix(a.force,b.force,t),tip=mix(a.tip,b.tip,t)
   const use=charge.used+(charge.integrate?mix(a.inkUse,b.inkUse,t):charge.cost*u),remaining=Math.exp(-use)
   const hydration=clamp(.72*tip+.28*charge.water*remaining)
   const dry=clamp(1-hydration),travel=clamp(1-Math.exp(-use*(mode==='tip'?8.4:2.25)))
   const tuft=v+.035*Math.sin(u*13+phase+v*4)+.11*field(v*4+phase,u*6)
   const streak=field(tuft*13+phase,u*3)*.71+field(tuft*39+phase,u*9)*.44
   const tooth=field(x*.62,y*.59)*.64+field(x*.17,y*.21)*.39
   const fracture=(.08+.055*dry)*field(x*.066+phase,y*.085)+.048*tooth+.05*streak
   const heel=clamp((Math.sqrt(dist[j])-Math.abs(v))*.88)
   const edge=clamp((1+fracture-Math.sqrt(dist[j])-.37*heel)*Math.max(2,r*.89)+.48)
   if(!edge)continue
   const pressure=p*.215+.34+hydration*.69
   const breaks=clamp((pressure-.49+.52*streak+tooth*.31-.18*v*v+.13*field(x*.06,y*.03))*5.5)
   const contact=edge*mix(1,breaks,clamp((dry-.27)*1.47))
   // Tip-loaded strokes grow pale along the length and toward the belly side.
   const fromBelly=mode==='tip'?clamp(travel*.84+.88*p*(.5+v*.5)+.43*streak+.21*field(x/12,y/19)-.06):clamp(travel+.16*p*(v*.5+.5))
   const concentration=mix(tipInk,core,fromBelly)
   const d=(mode==='running'?4.35:4.4)*base*concentration*(.35+.65*remaining)*(.75+.26*p+.29*streak+.16*tooth)
   const continuity=clamp(1-Math.abs(v+.15*Math.sin(u*11+phase))*1.8)*.21
   depth[i]+=Math.max(contact,edge*continuity)*d
   wet[i]=Math.min(1,wet[i]+contact*hydration*(.52+.48*p)*m.opacity)
  }
 }
 function commit(){
  const img=ctx.createImageData(W,H),d=img.data,moist=ctx.createImageData(W,H),a=moist.data
  for(let j=0;j<n;j++){
   const i=j*4
   // The optical solver reconstructs depth on white; a neutral carbon layer
   // is converted to premultiplied coverage at the boundary, never a white matte.
   d[i+3]=255*(1-Math.exp(-depth[j]))
   a[i+3]=255*wet[j]
  }
  ctx.putImageData(img,0,0)
  const layer=document.createElement('canvas');layer.width=W;layer.height=H
  layer.getContext('2d').putImageData(moist,0,0)
  film.drawImage(layer,0,0)
 }
 function monochrome(m){
  const x=parseInt(m.color.slice(1),16),l=.25*(x>>16)+.65*((x>>8)&255)+.10*(x&255)
  const power=mode==='dry'?1.46:mode==='bloom'?1.72:1.23
  const tone=Math.round(255*Math.pow(l/255,power*strength))
  return {...m,color:'#'+tone.toString(16).padStart(2,'0').repeat(3)}
 }
 return {mode,detailed,water,sizing,dip,write,commit,monochrome}
}
