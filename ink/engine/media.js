// The only painting input is the DragonInk path list. Each medium lays its
// own marks on paper or uses the laid-down tones as a guide for cuts and lines.
function drawMedium(...args){
 const it=mediumPasses(...args)
 let r
 do{r=it.next()}while(!r.done)
 return r.value
}
// 2026-12-29: preserve ribbon/brush alpha before calculating paper interactions.
function* mediumPasses(canvas,art,{medium,grain=1,spacing=1,water=.55,coverage=null}){
 const W=canvas.width=art.w,H=canvas.height=art.h,S=Math.sqrt(W*H)/1200
 const g=canvas.getContext('2d',{willReadFrequently:true})
 let state=345267
 const rnd=()=>((state=Math.imul(state,1664525)+1013904223>>>0)/4294967296)
 const clip=(x,l=0,h=1)=>Math.max(l,Math.min(h,x)),lerp=(a,b,t)=>a+(b-a)*t
 const L=(a,b,c)=>.255*a+.635*b+.11*c, rgb=(r,g,b)=>'rgb('+r+','+g+','+b+')'
 const wet=medium==='watercolor',chalk=medium==='pastel',coal=medium==='charcoal',wood=medium==='woodcut'
 const paper=coal?[240,235,222]:wood?[249,226,178]:[253,248,234]
 const color=m=>{const n=parseInt(m.color.slice(1),16);return [n>>16,(n>>8)&255,n&255]}
 const directed=m=>m.pressureCurve||m.pressure||m.pressureGain!=null||m.attack!=null||m.release!=null||m.motion||m.ending
 let mask=null,contactMap=null
 // Defer the extra surface until a path actually carries pressure.
 function lay(m,c,opacity){
  if(!mask){
   const layer=document.createElement('canvas');layer.width=W;layer.height=H
   mask=layer.getContext('2d',{willReadFrequently:true});mask.lineCap=mask.lineJoin='round'
  }
  InkForce.paintRibbon(g,{...m,color:c,opacity},m.points,wet?'wash':medium,mask)
 }
 function stroke(p,w,c,a,off=0,jitter=0){
  if(a<=0)return
  g.beginPath();g.globalAlpha=clip(a);g.strokeStyle=c;g.lineWidth=Math.max(.22,w)
  for(let j=0;j<p.length;j++){
   const [x,y]=p[j]
   if(!off&&!jitter){g.lineTo(x,y);continue}
   const before=p[Math.max(0,j-1)],after=p[Math.min(p.length-1,j+1)]
   const dx=after[0]-before[0],dy=after[1]-before[1],t=(off+jitter*(rnd()-.5))/(Math.hypot(dx,dy)||1)
   g.lineTo(x-dy*t,y+dx*t)
  }
  g.stroke()
 }
 function blur(r){
  const c=document.createElement('canvas');c.width=W;c.height=H
  const b=c.getContext('2d',{willReadFrequently:true})
  b.filter='blur('+r+'px)';b.drawImage(canvas,0,0)
  b.globalCompositeOperation='destination-over';b.drawImage(canvas,0,0)
  return b.getImageData(0,0,W,H).data
 }
 // Transparent wash, broad rubbed value, or an opaque underpainting.
 g.fillStyle=rgb(...paper);if(!coverage)g.fillRect(0,0,W,H);g.lineJoin=g.lineCap='round'
 for(let j=0;j<art.strokes.length;j++){
  if(j&&j%32===0)yield [j,"铺设笔触"]
  const m=art.strokes[j],b=m.width,P=m.points,alpha=m.opacity
  if(mask&&!directed(m)){
   // Later unmodulated marks cover earlier pressure along with the colour.
   mask.save();mask.globalCompositeOperation='destination-out'
   mask.globalAlpha=alpha;mask.lineWidth=b*(wet||coal?1.24:1.07)
   mask.beginPath();for(const [x,y] of P)mask.lineTo(x,y)
   mask.stroke();mask.restore()
  }
  if(directed(m)){
   if(alpha<=0)continue
   const [r,v,k]=color(m),l=L(r,v,k)
   const c=coal?rgb(l,l,l):wet?rgb(r*1.07-.07*l,v*1.07-.07*l,k*1.07-.07*l):m.color
   lay(m,c,alpha*(coal?.83:wet?.69:chalk?.89:1))
   continue
  }
  if(wet){
   const [r,v,k]=color(m),l=L(r,v,k)
   const wash=rgb(r*1.07-.07*l,v*1.07-.07*l,k*1.07-.07*l)
   const large=b>S*10,wetness=large?.53:.71
   stroke(P,b*1.24,wash,alpha*wetness,0,b*.17)
   if(rnd()<.29)stroke(P,b*.13, wash,alpha*.24,(rnd()-.5)*b,b*.095)
  }else if(coal){
   let l=L(...color(m))
   stroke(P,b*1.24,rgb(l,l,l),alpha*.71,0,b*.10)
  }else stroke(P,b*1.07,m.color,alpha*(chalk?.79:1))
 }
 if(coverage){
  const raw=g.getImageData(0,0,W,H).data
  for(let i=0;i<coverage.length;i++)coverage[i]=raw[i*4+3]
  g.save();g.globalAlpha=1;g.globalCompositeOperation='destination-over';g.fillStyle=rgb(...paper);g.fillRect(0,0,W,H);g.restore()
 }
 yield [art.strokes.length,"媒材肌理",true]
 if(mask){
  contactMap=mask.getImageData(0,0,W,H).data
  mask.canvas.width=0;mask=null
 }
 g.globalAlpha=1
 if(chalk||coal){
  // Parallel broken facets, colored side strokes, and rubbed or lifted charcoal.
  if(coal){
   let softened=blur(3.1*S)
   g.putImageData(new ImageData(softened,W,H),0,0)
  }
  g.lineCap='butt'
  for(const m of art.strokes){
   if(directed(m))continue
   const p=m.points,b=m.width,[r,v,k]=color(m),l=L(r,v,k)
   const n=coal?3:4
   for(let a=0;a<n;a++){
    const from=Math.floor(rnd()*Math.max(1,p.length-2)*.6)
    const to=Math.min(p.length,from+2+Math.floor(rnd()*p.length))
    const shade=(rnd()-.47)*(coal?65:74),warm=(rnd()-.5)*62
    const tint=coal?rgb(l+shade,l+shade,l+shade):rgb(r+shade+warm,v+shade,k+shade-warm)
    stroke(p.slice(from,to),Math.max(S*.54,b*(.034+.13*rnd())),tint,m.opacity*(coal?.4:.63),(rnd()-.5)*b*.95,b*.065)
   }
  }
  g.globalAlpha=1
 }
 const out=g.getImageData(0,0,W,H),d=out.data
 if(medium==='pointillism'){
  // Sample pigment from the original ground but leave real paper between
  // the dabs. Otherwise a fully painted ground hides changes in density.
  const source=contactMap?d.slice():d
  if(contactMap){
   for(let i=0;i<d.length;i+=4)if(contactMap[i+3]){
    const open=(.94-.64*contactMap[i]/255)*contactMap[i+3]/255
    for(let k=0;k<3;k++)d[i+k]=lerp(d[i+k],paper[k],open)
   }
   g.putImageData(out,0,0)
  }
  colorDabs(g,source,W,H,S,spacing,rnd,contactMap)
  d.set(g.getImageData(0,0,W,H).data)
 }
 // Coherent paper texture and cut-line deflection at two spatial frequencies.
 const noise=Float32Array.from({length:65536},()=>rnd()-.5)
 function field(x,y){
  let ix=Math.floor(x),iy=Math.floor(y),a=x-ix,b=y-iy
  const at=(u,v)=>noise[(u&255)+256*(v&255)]
  a=a*a*(3-2*a);b=b*b*(3-2*b)
  return lerp(lerp(at(ix,iy),at(ix+1,iy),a),lerp(at(ix,iy+1),at(ix+1,iy+1),a),b)
 }
 const soft=wet||coal||wood||medium==='hatching'?blur(Math.max(.65,S*(wet?1.5+2.8*water:coal?1.55:1.85))):null
 for(let y=0;y<H;y++)for(let x=0;x<W;x++){
  const i=4*(y*W+x),u=x/S,v=y/S,l=L(d[i],d[i+1],d[i+2])
  const p=contactMap&&contactMap[i+3]>32?contactMap[i]/255:null
  const tooth=rnd()-.5,grainy=field(u*.43,v*.43)
  const grit=(tooth*.72+grainy*.58)*grain
  if(wet){
   const w=field(u/60,v/60),w2=field(u/17+41,v/17)
   const X=clip(Math.round(x+S*(w*3+w2*3+grit*1.8)),0,W-1),Y=clip(Math.round(y+S*(w2*3+grit*2.3)),0,H-1)
   const j=4*(Y*W+X),neighbour=L(soft[j],soft[j+1],soft[j+2])
   // Use optical density for a transparent stain. Suppress pigment
   // transport across strong value boundaries, and gather it on the dark side.
   const delta=neighbour-l,barrier=1/(1+(delta/21)**2)
   const flow=water*(.08+.77*barrier)*(p==null?1:.55+.6*p)
   const rim=clip((delta-1)/34)*(.45+.26*water)*(p==null?1:.5+.9*p)
   const valley=field(u*.29,v*.29+12)*grain
   const wash=.66+.22*w+.13*w2+rim+.12*grit+water*.17*valley
   for(let k=0;k<3;k++){
    const color=lerp(d[i+k],soft[j+k],flow)
    const density=clip((wash+(k===2?.04:0)+.05*valley*(2-k))*(p==null?1:.52+.64*p),.16,1.36)
    const transmittance=clip((color+8)/(paper[k]+8),.024,1.1)
    d[i+k]=(paper[k]+8)*Math.pow(transmittance,density)-8+grit*10
   }
  }else if(chalk){
   // The same paper relief is used by adjacent strokes. Shallow
   // pressure only reaches the peaks and leaves the valleys unfilled.
   const force=p==null?clip(.73+.18*(1-l/255)+.11*field(u/22,v/22)):.23+.75*p
   const toothHeight=clip(.52+grit*.86+grain*field(u*.19+8,v*.19)*.24)
   const contact=clip((force-toothHeight)*5+.33)
   const transfer=p==null?.61+.39*contact:.28+.72*contact
   for(let k=0;k<3;k++)d[i+k]=lerp(paper[k],d[i+k]*.97+6+grit*42,transfer)
  }else if(coal){
   const rubbed=p==null?.64*l+.36*soft[i]:lerp(soft[i],l,.3+.6*p),drag=field(u/11,v/5)
   const value=clip((rubbed-8)/226+grit*.19+drag*.066-clip((soft[i]-l)/48)*.22)
   const contact=clip((.81-value*.22-(.5+grit*.84))*4+.47)
   const lift=clip((l-soft[i])/36)*.25+(1-contact)*.24+(p==null?0:.31-.39*p)
   for(let k=0;k<3;k++)d[i+k]=lerp([27,25,24][k],paper[k],clip(value+lift))
  }else if(medium==='pointillism'){
   for(let k=0;k<3;k++)d[i+k]+=grit*21
  }else{
   const tone=L(soft[i],soft[i+1],soft[i+2])
   const edge=clip((tone-l-2)/19),bend=field(u/54,v/51),undulation=field(u/13,v/12)
   const wobble=bend*6+undulation*1.2+grit*.58
   const cut=(z,width)=>clip((width-Math.abs(z-Math.round(z)))*Math.min(28,S*6)+.5)
   if(wood){
    const bite=p==null?0:(p-.5)*.31
    const scar=cut((v+u*.23+Math.sin(u*.026+v*.01)*3.6+wobble)/(8.2*spacing),clip((tone-45)/215+bite,0,.48)+.16*bend-.058)
    const vermilion=d[i]-d[i+1]>43&&d[i]>130
    const ink=vermilion?[181,57,35]:[19,40,53]
    const clear=vermilion?clip(scar*.23):clip(Math.max(clip((tone-151+grit*15)/20),scar)-edge*.95)
    for(let k=0;k<3;k++)d[i+k]=lerp(ink[k],paper[k],clear)+grit*22
   }else{
    const dark=clip((225-tone)/214)
    const value=clip(Math.max(edge*.93,dark*.17+dark**3*.26))
    for(let k=0;k<3;k++)d[i+k]=lerp(paper[k],[44,33,28][k],value)+grit*16
   }
  }
 }
 g.putImageData(out,0,0)
 if(medium==='hatching')hatchLines(g,soft,W,H,S,spacing,rnd,contactMap)
 // A tapered gouge follows the gesture, not the direction of the key block.
 if(wood||medium==='hatching'){
  for(const m of art.strokes){
   if(directed(m))continue
   const l=L(...color(m)),p=m.points
   if(p.length<3||rnd()>(wood?.105:.34)||m.width>27*S)continue
   if(wood&&(l<48||l>158||parseInt(m.color.slice(1,3),16)-parseInt(m.color.slice(3,5),16)>48))continue
   if(!wood&&l>138)continue
   const width=wood?Math.min(1.65*S,m.width*.17):Math.min(1.35*S,m.width*.14)
   const len=Math.max(3,Math.ceil(p.length*(.4+.6*rnd())))
   const q=wood?'#f9e2b2':'#2c211c'
   g.fillStyle=q;g.globalAlpha=wood?.87:.65
   g.beginPath()
   for(const sign of [1,-1])for(let j=0;j<len;j++){
    const t=sign>0?j:len-1-j,pre=p[Math.max(t-1,0)],post=p[Math.min(t+1,len-1)]
    const dx=post[0]-pre[0],dy=post[1]-pre[1]
    const w=sign*width*Math.sin(Math.PI*t/(len-1))/(Math.hypot(dx,dy)||1)
    g.lineTo(p[t][0]-w*dy,p[t][1]+w*dx)
   }
   g.fill()
  }
  g.globalAlpha=1
 }
}
