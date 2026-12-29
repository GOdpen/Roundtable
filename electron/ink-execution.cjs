'use strict'
const fs=require('node:fs'),path=require('node:path')
const {Sheet}=require('./ink-canvas.cjs')
const {dataImage,fromData,available,check,range,save,read,hash,asBytes}=require('./ink-documents.cjs')
const {thumb}=require('./ink-director.cjs')
const {sleep}=require('../ink/live/job.cjs')
const reg=require('../ink/live/registry.cjs')
const limits=require('../ink/engine/stroke-limits.js')
const force=require('../ink/engine/force.js')
function legacy(doc,media=false){
 const art=limits.normalize(doc,force,(s,i)=>{
  s.kind??='pen';s.opacity??=1
  if(media){
   check(['pen','line'].includes(s.kind),'独立着色只支持画笔和线段，含橡皮的旧稿请在分层画室打开')
   if(s.points[0]?.length>2){
    const n=s.points[0].length
    check(n<=4&&!s.pressure&&!s.times&&s.points.every(p=>p.length===n&&p.every(Number.isFinite)),'请统一使用 [x,y,p] 或 [x,y,p,ms]')
    s.pressure=s.points.map(p=>p[2])
    if(n===4)s.times=s.points.map(p=>p[3])
    s.points=s.points.map(p=>p.slice(0,2))
   }
  }
  check(/^#[\da-f]{6}$/i.test(s.color)&&range(s.opacity,0,1)&&range(s.width,.001,16384),'第 '+(i+1)+' 笔颜色、透明度或笔宽无效')
 })
 if(doc.src){
  check(!media,'着色不能丢弃工程底图，请先在分层画室打开')
  check(typeof doc.src==='string'&&/^data:image\/(png|jpeg|webp);base64,/i.test(doc.src),'仅允许内嵌图片底稿')
  art.src=doc.src
 }
 return art
}
async function dragon(host,live,sheet,q){
 const j=live.j,replay=j.mode==='replay',raw=read(q.source)
 const rt=raw.format==='RTInk-3',doc=rt?fromData(raw):legacy(raw)
 if(rt&&raw.background)doc.background=available(host.store,raw.background)
 if(q.limit!=null){
  check(range(q.limit,0,doc.strokes.length,true),'分支笔号越界')
  doc.strokes.length=q.limit;delete doc.ends
 }
 const w=doc.width||doc.w,h=doc.height||doc.h,n=doc.strokes.length
 if(q.resume)check(range(q.offset,0,n,true),'恢复位置越界')
 const project=path.join(live.dir,'手稿.json')
 live.set({width:w,height:h,total:n,phase:'打开笔迹',project:replay?q.source:undefined})
 if(!rt)await sheet.call('replayLoad',{art:doc})
 const image=async(count,max)=>rt?(await host.docs.render({...doc,strokes:doc.strokes.slice(0,count)},{max})).url:
  sheet.call('replayStep',{count,max})
 const draw=async(count,phase,exact=false)=>{
  const url=await image(count,850)
  if(exact){live.beforePause='独立轨迹回放';live.set({status:'paused',count})}
  await live.step(count,n,phase,thumb(url))
 }
 if(replay){
  live.lastView=Date.now()
  live.set({ready:true,phase:'独立轨迹回放'})
  for(;;){
   if(live.seek!=null){
    const count=live.seek;live.seek=null
    await draw(count,'回看第 '+count+' 笔',true)
   }else if(live.restart){
    live.restart=false;await draw(0,'从头回放')
   }else if(j.count>=n)await draw(n,'回放到末笔',true)
   else {
    await draw(Math.min(n,j.count+Math.max(1,Math.ceil(n*j.speed/120))),'独立轨迹回放')
    await sleep(Math.max(55,110/(n<120?j.speed:1)))
   }
  }
 }
 live.checkpoint=()=>{
  save(project,JSON.stringify({...doc,strokes:doc.strokes.slice(0,j.count)}))
  live.set({project,checkpointCount:j.count})
 }
 if(q.offset)await draw(q.offset,'从已落笔位置恢复')
 while(j.count<n){
  await live.gate()
  await draw(Math.min(n,j.count+Math.max(1,Math.ceil(n/108))),'固定轨迹落笔')
  await sleep(q.sample?130:85)
 }
 live.set({phase:'导出工程'})
 live.checkpoint()
 return image(n,0)
}
async function material(host,live,sheet,q){
 const json=/\.json$/i.test(q.source),medium=q.medium||'oil'
 const settings={medium,grain:1,flex:.32,relief:1}
 live.set({phase:json?'读取笔路':'分析参考，规划笔路',medium})
 const art=json?legacy(read(q.source),true):await sheet.call('trace',{input:dataImage(host.store,q.source),medium,
  name:q.name,longEdge:q.longEdge??2000,budget:q.budget??14000})
 const n=art.strokes.length
 check(n,'未找到可以着色的笔迹')
 art.ends??=[n]
 const plan=path.join(live.dir,'笔迹.json'),checkpoint=path.join(live.dir,'.oilink-state-v1.gz')
 const body=JSON.stringify(art),digest=hash(body)
 let restore
 if(q.resume){
  const file=path.join(reg.folder(q.parentId),'.oilink-state-v1.gz')
  const m=host.records.get(reg.job(q.parentId))
  check(m?.oilDigest&&hash(fs.readFileSync(file))===m.oilDigest,'检查点已过期或版本不兼容，请打开原始笔路')
  const state=read(file)
  check(state.version===3&&state.digest===digest,'检查点与笔迹不匹配')
  restore=state.restore
 }
 save(plan,body)
 live.set({total:n,width:art.w,height:art.h,plan,project:plan,settings})
 const start=await sheet.call('materialStart',{art,settings,restore})
 if(medium==='oil')live.checkpoint=async()=>{
  if(!live.j.count||live.j.count>=n)return
  const state=await sheet.call('checkpoint')
  const data=JSON.stringify({version:3,digest,restore:state})
  save(checkpoint,data)
  const m=host.records.get(live.j)
  m.oilDigest=hash(data);host.records.save(m)
  live.set({checkpoint,checkpointCount:state.count})
 }
 await live.step(start,n,restore?'恢复油画检查点':'准备着色')
 for(;;){
  const r=await sheet.call('materialNext',{max:live.watching?840:0})
  await live.step(r.count,n,r.phase,r.url?thumb(r.url):undefined)
  if(r.done)break
  await sleep(10)
 }
 live.set({phase:'导出着色作品',checkpoint:undefined})
 if(fs.existsSync(checkpoint))fs.unlinkSync(checkpoint)
 return sheet.call('read')
}
async function poster(host,live,sheet,q){
 let scene,input
 if(/\.json$/i.test(q.source)){
  scene=read(q.source)
  check(scene.format==='PosterInk-2'&&scene.src&&Array.isArray(scene.strokes)&&scene.strokes.length<=25000,'请选择有效 PosterInk-2 工程')
  for(const s of scene.strokes){
   check(range(s.width,.001,2000)&&Array.isArray(s.points)&&s.points.length<=20000&&s.points.every(p=>Array.isArray(p)&&p.length>=2&&p.every(n=>range(n,-100000,100000))),'题字笔迹越界')
  }
  check(Array.isArray(scene.titlePos)&&range(scene.titlePos[2],.001,100)&&range(scene.weight,.001,30),'题字尺寸无效')
 }else input=dataImage(host.store,q.source)
 const r=await sheet.call('title',{input,scene,text:q.text})
 const {total,art}=r
 limits.check(art.strokes.length)
 const project=path.join(live.dir,'龙墨题字.json')
 save(project,JSON.stringify(art));save(path.join(live.dir,'题字工程.json'),JSON.stringify(r.scene))
 live.set({total,project,width:art.w,height:art.h,phase:'准备题字'})
 for(let i=0;i<total;i++){
  const f=await sheet.call('poster',{max:live.watching?850:0})
  await live.step(f.count,total,'题字 · 按书写动作落笔',f.url?thumb(f.url):undefined)
  await sleep(96)
 }
 live.set({phase:'导出透明题字与分层作品'})
 const layers=await sheet.call('poster',{exportLayers:true})
 save(path.join(live.dir,'题字层.png'),asBytes(layers.alpha))
 save(path.join(live.dir,'作品.psd'),Buffer.from(layers.psd,'base64'))
 return sheet.call('read')
}
async function execute(host,live,q){
 const sheet=live.sheet=new Sheet()
 try{
  const fn=q.engine==='poster'?poster:q.engine==='oil'?material:dragon
  const url=await fn(host,live,sheet,q)
  const posterFile=path.join(live.dir,'作品.png')
  save(posterFile,asBytes(url))
  live.set({poster:posterFile,output:live.dir})
 }finally{sheet.close()}
}
module.exports={execute}
