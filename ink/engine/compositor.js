'use strict'
;(()=>{
 const canvas=(w,h)=>{const c=document.createElement('canvas');c.width=w;c.height=h;return c}
 const ctx=c=>c.getContext('2d',{willReadFrequently:true})
 const image=async url=>{
  if(!/^data:image\/(png|jpeg|webp);base64,/i.test(url))throw Error('仅支持 PNG、JPEG 或 WebP 底图')
  const im=new Image();im.src=url;await im.decode();InkLimits.dimensions(im.width,im.height);return im
 }
 function frame(c,max=0,region){
  const w=c.width,h=c.height
  if(!max&&!region)return c.toDataURL()
  const x=region?Math.floor(w*region.x):0,y=region?Math.floor(h*region.y):0
  const a=region?Math.ceil(w*(region.x+region.w))-x:w,b=region?Math.ceil(h*(region.y+region.h))-y:h
  const k=max?Math.min(1,max/Math.max(a,b)):1
  const out=canvas(Math.max(1,Math.round(a*k)),Math.max(1,Math.round(b*k)))
  const g=ctx(out);g.imageSmoothingQuality='high';g.drawImage(c,x,y,a,b,0,0,out.width,out.height)
  return out.toDataURL()
 }
 function clip(g,r,w,h){
  if(!r)return
  const x=Math.ceil(r.x*w),y=Math.ceil(r.y*h)
  g.beginPath();g.rect(x,y,Math.max(0,Math.floor((r.x+r.w)*w)-x),Math.max(0,Math.floor((r.y+r.h)*h)-y));g.clip()
 }
 function mark(m,options){
  const out={...m}
  if(options.load!=null)out.load=options.load
  if(out.points.length===1){
   const [x,y]=out.points[0]
   out.points=[[x,y],[x+Math.max(.1,.2*out.width),y]]
   if(out.pressure)out.pressure=[out.pressure[0],out.pressure[0]]
  }
  return out
 }
 // Materials are evaluated on their own surfaces. Erasures and region changes
 // close a run before composition, so no wet or relief data crosses the mask.
 function pigment(w,h,strokes,options){
  const c=canvas(w,h),{medium}=options
  const art={w,h,strokes:strokes.map(m=>mark(m,options)),ends:[strokes.length]}
  if(medium==='ink'||medium==='watercolor'){
   const layer=canvas(w,h)
   washPaint(c,art,{...options,layer})
   return layer
  }
  const coverage=new Uint8ClampedArray(w*h)
  if(medium==='oil'){
   const o=oil(c,art,{...options,coverage})
   while(o.count<strokes.length)o.apply()
   o.show()
  }else drawMedium(c,art,{...options,coverage})
  const result=canvas(w,h),pixels=ctx(c).getImageData(0,0,w,h),data=pixels.data
  const ground=medium==='charcoal'?[240,235,222]:medium==='oil'?[173,152,111]:medium==='woodcut'?[249,226,178]:[253,248,234]
  for(let i=0;i<coverage.length;i++){
   const alpha=coverage[i],off=i*4
   data[off+3]=alpha
   if(alpha&&alpha<255)for(let k=0;k<3;k++)data[off+k]=ground[k]+(data[off+k]-ground[k])*255/alpha
  }
  ctx(result).putImageData(pixels,0,0)
  return result
 }
 const cache=new Map()
 function surface(w,h,layer){
  const old=cache.get(layer.id)
  if(old&&old.tag===layer.tag&&old.c.width===w&&old.c.height===h)return old.c
  const c=canvas(w,h),g=ctx(c)
  let run=[],box=null,key=''
  const finish=()=>{
   if(!run.length)return
   g.save();clip(g,box,w,h)
   g.drawImage(pigment(w,h,run,{...layer.settings,medium:layer.medium}),0,0)
   g.restore();run=[]
  }
  for(const m of layer.strokes){
   if(layer.medium==='dragon'||m.kind==='eraser'){
    finish()
    g.save();clip(g,m.clip,w,h);paint(g,m);g.restore()
   }else{
    const region=JSON.stringify(m.clip||null)
    if(region!==key){finish();key=region;box=m.clip}
    run.push(m)
   }
  }
  finish()
  if(layer.tag){
   cache.set(layer.id,{c,tag:layer.tag})
   let size=0
   for(const [id,x] of [...cache].reverse()){
    size+=x.c.width*x.c.height
    if(size>32000000)cache.delete(id)
   }
  }
  return c
 }
 // Preserve DragonInk paper spacing and colour for imported notebooks.
 function ruling(g,w,h,paper){
  if(!paper||paper==='plain')return
  const step=paper==='lines'?64:40
  g.save();g.strokeStyle='#e9e6f6';g.fillStyle='#dbd4ec';g.lineWidth=1.3;g.beginPath()
  for(let x=step;x<w;x+=step){
   if(paper==='dots')for(let y=step;y<h;y+=step)g.fillRect(x,y,3,3)
   if(paper==='grid'){g.moveTo(x,0);g.lineTo(x,h)}
  }
  if(paper!=='dots')for(let y=step;y<h;y+=step){g.moveTo(0,y);g.lineTo(w,y)}
  g.stroke();g.restore()
 }
 async function compose({w,h,layers,base,paper,paperColor,only,max,region}){
  InkLimits.dimensions(w,h)
  const c=canvas(w,h),g=ctx(c)
  if(!only){
   g.fillStyle=paperColor||'white';g.fillRect(0,0,w,h)
   if(base)g.drawImage(await image(base),0,0,w,h)
   else ruling(g,w,h,paper)
  }
  for(const layer of layers){
   if(only?layer.id!==only:!layer.visible)continue
   g.globalAlpha=only?1:layer.opacity
   g.drawImage(surface(w,h,layer),0,0)
  }
  return {url:frame(c,max),crop:region?frame(c,0,region):undefined}
 }
 // A dedicated view of the clean composite. No annotation ever touches
 // the cached layer surfaces, replay cursor, or the exported artwork.
 async function marked({input,marks,max=1152}){
  const base=await image(input)
  const k=Math.min(1,max/Math.max(base.width,base.height))
  const w=Math.max(1,Math.round(k*base.width)),h=Math.max(1,Math.round(k*base.height))
  const c=canvas(w,h),g=ctx(c)
  g.imageSmoothingQuality='high'
  g.drawImage(base,0,0,w,h)
  const url=frame(c)
  if(!marks?.length)return {url}
  g.lineCap=g.lineJoin='round'
  for(const mark of marks){
   g.strokeStyle=mark.color
   g.lineWidth=Math.max(.5,mark.width*Math.min(w,h))
   g.beginPath()
   const [x,y]=mark.points[0]
   g.moveTo(x*w,y*h)
   if(mark.points.length===1)g.lineTo(x*w+.01,y*h)
   for(let i=1;i<mark.points.length;i++)g.lineTo(mark.points[i][0]*w,mark.points[i][1]*h)
   g.stroke()
  }
  return {url,marked:frame(c)}
 }
 let fixed
 async function trace({input,longEdge,budget,medium,name}){
  const im=await image(input),r=longEdge/Math.max(im.width,im.height)
  if(Math.min(im.width,im.height)*10<Math.max(im.width,im.height))throw Error('超过 10:1 的长图请分段处理')
  return plan(im,{width:Math.round(im.width*r),height:Math.round(im.height*r),crop:[0,0,im.width,im.height],
   seed:879823,matte:'#ede6d4',flow:1,guides:[],budget,medium,name})
 }
 async function materialStart({art,settings,restore}){
  const {w,h}=art,c=canvas(w,h),n=art.strokes.length
  fixed={c,n,count:0}
  if(settings.medium==='oil'){
   const o=fixed.oil=oil(c,art,{...settings,incremental:true})
   if(restore){
    const get=async data=>new Response(new Blob([Uint8Array.from(atob(data),ch=>ch.charCodeAt(0))]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
    const {paint,z,count,layer,seed}=restore
    o.restore({count,layer,seed,paint:new Uint8ClampedArray(await get(paint)),z:new Float32Array(await get(z))})
    fixed.count=o.count;o.show(true)
   }
  }else{
   fixed.iter=['ink','watercolor'].includes(settings.medium)?washPasses(c,art,settings):mediumPasses(c,art,settings)
  }
  return fixed.count
 }
 function materialNext({max}){
  const f=fixed,t=performance.now()
  let phase='媒材着色',done=false
  if(f.oil){
   do{if(f.oil.count<f.n)f.oil.apply()}while(f.oil.count<f.n&&performance.now()-t<100)
   f.count=f.oil.count
   done=f.count===f.n
   if(max||done)f.oil.show(done)
   phase='油画 · 颜料堆积'
  }else{
   do{
    const result=f.iter.next()
    if(result.done){done=true;f.count=f.n;phase='完成显色';break}
    ;[f.count,phase]=result.value
    if(result.value[2])break
   }while(performance.now()-t<115)
  }
  return {count:f.count,phase,done,url:max?frame(f.c,max):undefined}
 }
 async function checkpoint(){
  const {paint,z,count,layer,seed}=fixed.oil.state()
  const encode=async bytes=>{
   const stream=new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'))
   return await new Promise((ok,no)=>{
    const r=new FileReader();r.onload=()=>ok(r.result.split(',')[1]);r.onerror=no
    new Response(stream).blob().then(b=>r.readAsDataURL(b),no)
   })
  }
  return {count,layer,seed,paint:await encode(paint),z:await encode(z)}
 }
 const load=file=>new Promise((ok,no)=>{
  const el=document.createElement('script');el.src=file;el.onload=ok;el.onerror=no;document.head.appendChild(el)
 })
 async function title({input,scene,text}){
  if(typeof hanzi==='undefined')await load('hanzi.js')
  const base=await image(input||scene.src),w=base.width,h=base.height,scale=Math.min(w,h)/2000
  const d=scene||{format:'PosterInk-2',ink:'#191713',weight:1,dry:1,grain:.105,flex:.57,pathMode:'steady',seal:[],showSeal:false,sealPos:[0,0,1],titlePos:[0,0,1]}
  if(input)d.src=input
  if(text){d.text=text;d.strokes=titleStrokes(text,base,scale);d.titlePos=[0,0,1];d.showSeal=false}
  const point=([x,y],[dx,dy,k])=>[(x*k+dx)*scale,(y*k+dy)*scale]
  const groups=d.strokes.map(s=>pressureV2(s.points.map(p=>[...point(p,d.titlePos),p[2],p[3]]),
   {width:s.width*scale*d.titlePos[2]*d.weight,dry:s.dry*d.dry,seed:s.seed,pathMode:d.pathMode||'legacy',pressureCurve:s.pressureCurve,
    motion:s.motion,ending:s.ending,pressureGain:s.pressureGain,attack:s.attack,release:s.release,grain:d.grain,flex:d.flex,color:d.ink}))
  if(d.showSeal)groups.push(d.seal.map(s=>({...s,width:s.width*d.sealPos[2]*scale,points:s.points.map(p=>point(p,d.sealPos))})))
  const paper=canvas(w,h);ctx(paper).drawImage(base,0,0)
  fixed={paper,c:canvas(w,h),ink:canvas(w,h),count:0,groups}
  return {scene:d,art:{w,h,paper:'plain',name:d.text,src:d.src,strokes:groups.flat()},total:groups.length}
 }
 async function poster({max,exportLayers}){
  const {paper,c,ink,groups}=fixed
  if(exportLayers){
   if(typeof PSD==='undefined')await load('psd.js')
   const bytes=new Uint8Array(PSD.writePsd({width:c.width,height:c.height,children:[{name:'无字底图',canvas:paper},{name:'书法题字',canvas:ink}]}))
   let binary=''
   for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192))
   return {alpha:frame(ink),psd:btoa(binary)}
  }
  const g=ctx(ink)
  for(const s of groups[fixed.count++]||[])paint(g,{...s,kind:'line'})
  ctx(c).drawImage(paper,0,0);ctx(c).drawImage(ink,0,0)
  return {count:fixed.count,url:max?frame(c,max):undefined}
 }
 async function replayLoad({art}){
  const {w,h}=art
  const paper=canvas(w,h)
  ctx(paper).fillStyle='white';ctx(paper).fillRect(0,0,w,h)
  if(art.src)ctx(paper).drawImage(await image(art.src),0,0,w,h)
  else ruling(ctx(paper),w,h,art.paper)
  fixed={paper,ink:canvas(w,h),c:canvas(w,h),count:0,strokes:art.strokes}
 }
 function replayStep({count,max}){
  const {paper,c,ink,strokes}=fixed,g=ctx(ink)
  if(count<fixed.count){g.clearRect(0,0,ink.width,ink.height);fixed.count=0}
  while(fixed.count<count)paint(g,strokes[fixed.count++])
  ctx(c).drawImage(paper,0,0);ctx(c).drawImage(ink,0,0)
  return max?frame(c,max):undefined
 }
 const methods={compose,marked,trace,materialStart,materialNext,checkpoint,title,poster,replayLoad,replayStep,read:({max})=>frame(fixed.c,max)}
 window.inkCommand=(key,payload)=>methods[key](payload)
})()
