'use strict'
// The model receives a projection of one committed document. Only this module
// decides the author, layer, mask and revision of accepted marks.
const fs=require('node:fs'),path=require('node:path')
const {check,range,layered,available,title,hash,save,read,asBytes,region,stroke,fromData}=require('./ink-documents.cjs')
const {validMarks}=require('./ink-vision.cjs')
const reg=require('../ink/live/registry.cjs')
const {sleep}=require('../ink/live/job.cjs')
const {nativeImage}=require('electron')
const thumb=url=>'data:image/jpeg;base64,'+nativeImage.createFromDataURL(url).toJPEG(85).toString('base64')
const total=stages=>stages.reduce((n,s)=>n+s.batches,0)
function key(s){
 if(s==null||s==='')return
 check(typeof s==='string'&&s.length<=160&&!/[\x00-\x1f]/.test(s),'模型或成员编号无效')
 return s
}
function owner(p){
 if(p.interaction!=null)check(['work','rp','chat'].includes(p.interaction),'会话模式错误')
 return {artistId:key(p.artistId),roomId:key(p.roomId),interaction:p.interaction}
}
function target(d,id){
 const layer=d.layers.find(l=>l.id===id)
 check(layer&&layer.visible&&layer.opacity>0&&!layer.locked,'目标层已被锁定、隐藏、移除或完全透明，请先调整图层')
 return layer
}
function normalize(host,p,d){
 const writable=d.layers.filter(l=>!l.locked&&l.visible&&l.opacity>0)
 check(writable.length,'请先解锁或显示一个目标图层')
 const items=p.stages?.length?p.stages:[{name:'创作',artist:p.artist,artistId:p.artistId,model:p.model,effort:p.effort,
  layerId:(writable.find(l=>l.name==='主体')||writable.at(-1)).id,batches:4}]
 check(Array.isArray(items)&&items.length<=4,'最多设置四个阶段')
 const stages=items.map(s=>{
  check(range(s.batches,1,4,true),'各阶段至少一批，合计不超过四批')
  target(d,s.layerId)
  check(!s.task||typeof s.task==='string'&&s.task.length<=4000,'阶段任务须在 4000 字内')
  return {name:title(s.name),task:s.task||'',layerId:s.layerId,batches:s.batches,artist:title(s.artist||'Codex'),
   artistId:key(s.artistId),model:key(s.model),effort:key(s.effort)}
 })
 check(total(stages)<=4,'一次确认的全部阶段最多四批')
 const refs=p.references||[]
 check(Array.isArray(refs)&&refs.length<=4,'最多选择 4 张参考')
 const references=[...new Set(refs.map(f=>available(host.store,f)))]
 const rect=region(p.region)
 check(!p.strictRegion||rect,'严格改稿需要选区')
 return {doc:d,prompt:p.prompt,stages,references,history:[],strokesOnly:p.strokesOnly===true,
  revision:rect?{region:rect,strictRegion:!!p.strictRegion}:undefined}
}
async function authorize(host,plan,again){
 const {doc:d,stages,prompt,references,revision:r,strokesOnly}=plan
 const detail=stages.map(s=>[s.name,s.artist,s.artistId,s.model||'默认模型',s.effort||'默认强度',target(d,s.layerId).name,s.batches+' 批',s.task].filter(Boolean).join(' · ')).join('\n')
 const scope=plan.automatic?'可写入可见且未锁定图层：'+d.layers.filter(l=>l.visible&&!l.locked&&l.opacity>0).map(l=>l.name).join('、')+'\n':''
 const feedback=plan.marks?.length?'另发送含本次批注的示意图，圈线不会进入作品。\n':''
 const images=strokesOnly?'仅发送可见笔迹，不传画面或参考。':'发送已落笔的可见合成图'+(r?.region?'和选区原图':'')+'、近期可见笔迹及以下参考（空白起稿可省图）。\n'+references.map(x=>path.basename(x)).join('、')
 await host.confirm(again?'从第 '+d.strokes.length+' 笔后另开新版？':'让 Codex 分批绘制这幅作品？',
  d.name+' · 版本 '+d.revision+' · 合计最多 '+total(stages)+' 批。仅发送本次要求与所列资料，不含群聊。\n'+detail+'\n'+scope+feedback+images+
  (r?.region?'\n'+(r.strictRegion?'严格限制写入选区':'选区仅作提示')+'（左、上、宽、高）'+[r.region.x,r.region.y,r.region.w,r.region.h].map(n=>(100*n).toFixed(1)+'%').join(' / '):'')+(r?.note?'\n改稿意见　'+r.note:'')+'\n创作要求　'+prompt,again?'确认续画':'开始创作')
}
async function start(host,q,p){
 const previous=!!p.documentId
 if(previous)check(Number.isInteger(p.revision),'请选择当前作品版本')
 const d=previous?host.docs.get(p.documentId,p.revision):layered(q.name)
 const plan=normalize(host,p,d)
 await authorize(host,plan,false)
 if(previous)host.docs.get(d.id,d.revision)
 else host.docs.persist(d)
 return host.launch({...q,...owner(p)},plan)
}
// Private main-process entry. The renderer cannot assign a workId to a
// standalone job or turn an external renderer into an authorized writer.
function prepare(host,p){
 check(reg.valid(p.documentId)&&key(p.workId)&&Number.isSafeInteger(p.revision),'作品或画面版本无效')
 check(key(p.artistId)&&key(p.requestId)&&range(p.feedbackVersion,0,Number.MAX_SAFE_INTEGER,true),'缺少画师、请求或反馈版本')
 check(typeof p.prompt==='string'&&p.prompt.trim()&&p.prompt.length<=6000,'请填写 1–6000 字的绘制要求')
 const d=host.docs.get(p.documentId,p.revision)
 const items=p.stages?.map(s=>{
  check(!s.artistId||s.artistId===p.artistId,'同一会话只能由当前画师落笔，请先切换画师')
  return {...s,artist:p.artist,artistId:p.artistId,model:s.model||p.model,effort:s.model?s.effort:s.effort||p.effort}
 })
 const plan=normalize(host,{...p,stages:items},d)
 const marks=validMarks(p.marks)
 check(!(marks.length&&plan.strokesOnly),'仅笔迹模式无法向画师发送圈画，请切换到支持看图的模型')
 if(marks.length)check(p.markRevision===p.revision,'圈画版次已改变，请重新定位批注')
 Object.assign(plan,{workId:p.workId,requestId:p.requestId,feedbackVersion:p.feedbackVersion,marks,automatic:!items?.length})
 const q={engine:'dragon',source:'codex',name:d.name,artist:plan.stages[0].artist,...owner(p)}
 return {plan,q}
}
async function recover(host,j,m,options){
 const {docs}=host
 let d
 if(m.documentId){
  const snapshot=path.join(reg.folder(j.id),'手稿.json')
  const old=docs.get(m.documentId)
  if(old.revision===m.documentRevision&&hash(JSON.stringify(old))===m.digest)d=old
  else {
   check(m.digest&&fs.existsSync(snapshot),'找不到本机已确认的版本，请从作品列表打开当前稿')
   d=read(snapshot)
   check(hash(JSON.stringify(d))===m.digest,'手稿与已确认版本不同，无法续画')
   // Prefer the actual current artwork, including any subsequent user locks,
   // only with explicit confirmation of the replacement input.
   if(old.revision>d.revision){
    await host.confirm('当前稿已修改，改用最新版本续画？','原作业 v'+d.revision+'，当前 v'+old.revision+'。将从当前稿新建版本，遵守现有锁层。','使用当前稿')
    d=old
   }
  }
 }else{
  const base=path.join(reg.folder(j.id),'手稿.json')
  const {history}=host.records.restore(m,j,j.project?base:undefined)
  d=fromData({w:1000,h:1000,name:m.name,strokes:history.flatMap(b=>b.strokes)})
 }
 const r=j.status==='revision'?m.requested:m.revision
 if(j.status==='revision')check(r?.note,'无法验证改稿意见来源')
 const stages=m.stages?.slice(m.stageIndex||0).map((s,i)=>i?s:{...s,model:options.model||s.model,effort:options.effort||s.effort,batches:Math.max(1,s.batches-(m.completed||0))})
 const plan=normalize(host,{...owner(m),artist:m.artist,prompt:m.prompt,model:options.model||m.model,effort:options.effort||m.effort,
  stages,references:m.references,strokesOnly:options.strokesOnly??m.strokesOnly,region:r?.region,strictRegion:r?.strictRegion},d)
 plan.revision=r
 await authorize(host,plan,true)
 if(m.documentId)docs.get(d.id,d.revision)
 plan.doc=docs.persist(docs.fork(d))
 return host.launch({engine:'dragon',source:'codex',name:m.name,parentId:j.id,artist:m.artist,...owner(m)},plan)
}
function previous(d){
 const visible=new Set(d.layers.filter(l=>l.visible&&l.opacity>0).map(l=>l.id))
 let left=48000,marks=[]
 for(let i=d.strokes.length-1;i>=0&&marks.length<120;i--){
  const s=d.strokes[i]
  if(!visible.has(s.layerId))continue
  left-=JSON.stringify(s).length
  if(left<0)break
  marks.push(s)
 }
 return marks.reverse()
}
function identity(live,plan,s,d){
 return {workId:plan.workId,requestId:plan.requestId,feedbackVersion:plan.feedbackVersion,artistId:s.artistId,
  revision:d.revision,documentId:d.id,jobId:live.j.id}
}
function writable(plan,d,layer){
 return plan.automatic?d.layers.filter(l=>l.visible&&l.opacity>0&&!l.locked):[layer]
}
function checkWriter(host,live,plan,s,d){
 check(!host.closed&&!live.done&&!live.changed&&live.pending!=='cancel'&&host.writers.get(d.id)===live.j.id,'画师已停止，未写入本批')
 const m=host.records.get(live.j)
 check(m&&m.documentRevision===d.revision&&m.requestId===plan.requestId,'作品或请求已发生变化，已保留原画')
 if(plan.workId&&host.planner.art?.canCommit){
  check(host.planner.art.canCommit(identity(live,plan,s,d))===true,'画师身份、授权或意见已变化，未写入旧笔迹')
 }
 host.docs.get(d.id,d.revision)
}
async function request(host,live,plan,m,s,d,layer,batch,stageNo){
 const {id}=live.j,r=plan.revision,art=host.planner.art
 const info=identity(live,plan,s,d)
 const v={...info,count:d.strokes.length,layerId:layer.id,layerName:layer.name,medium:layer.medium,stage:stageNo,batch,
  artist:s.artist,attached:false,crop:false,marked:false,replied:false}
 const record=(data={})=>{
  Object.assign(v,data);m.vision={...v};host.records.save(m)
  live.set({vision:m.vision})
 }
 const t=Date.now(),marks=batch===1?plan.marks:undefined
 const refs=!plan.workId||batch===1?plan.references:[]
 const need=!plan.strokesOnly&&!!(marks?.length||d.background||d.paperColor&&d.paperColor!=='#ffffff'||d.strokes.length||r?.region)
 let sent=false,input
 try{
  record({reason:plan.strokesOnly?'用户指定仅笔迹':need?'正在准备合成图':'空白起稿'})
  let models
  try{models=await host.catalog.models()}catch{throw Error('无法获取模型能力，请检查连接后重试')}
  const model=models.find(x=>s.model?x.id===s.model:x.isDefault)
  check(model,'所选模型当前不可用，请重新选择')
  check(!s.effort||model.efforts.includes(s.effort),'所选模型不支持当前思考强度')
  if(!plan.strokesOnly&&(need||refs.length))check(model.images===true,'所选模型未确认支持视觉，请换模型或明确选择仅笔迹续画')
  if(need){
   try{
    input=await host.input({...info,workId:plan.workId||d.id,marks,layer,region:r?.region,stage:stageNo,batch,artist:s.artist})
   }catch{throw Error('未能提取当前画面，请核对画面版本和原件后重新取图')}
  }
  const files=[...(input?.files||[])]
  if(!plan.strokesOnly)for(const f of refs)files.push({path:available(host.store,f),isImage:true,name:'用户参考'})
  const canvas={width:d.width,height:d.height,revision:d.revision,count:d.strokes.length,images:files.map(x=>x.name),layer:{id:layer.id,name:layer.name,medium:layer.medium,settings:layer.settings},
   stage:s.name,task:s.task,artist:s.artist,artistId:s.artistId,remaining:s.batches-m.completed,strictRegion:r?.strictRegion}
  if(plan.workId)canvas.writableLayers=writable(plan,d,layer).map(({id,name,medium,opacity})=>({id,name,medium,opacity}))
  await live.gate()
  checkWriter(host,live,plan,s,d)
  live.set({phase:'等待画师 · '+s.artist+' · 第 '+batch+' 批'})
  const onSubmitted=turnId=>{
   if(sent||host.closed)return
   sent=true
   // A stop can overtake the official submit acknowledgement. Preserve
   // the actual input, but never make a cancelled writer active again.
   const preview=input?.onSubmitted(turnId)
   if(live.done)return
   record({...preview,reason:preview?undefined:plan.strokesOnly?'用户指定仅笔迹':'空白起稿'})
   if(plan.workId&&batch===1)art?.submitted?.({...info,marked:!!marks?.length,attached:!!input})
   if(plan.revision?.note&&live.j.parentId){
    const parent=reg.job(live.j.parentId)
    if(parent.status==='revision'&&parent.revision&&host.records.get(parent)){
     parent.revision.received=true;parent.phase='改稿要求已随新版请求送达';parent.updatedAt=Date.now();reg.save(parent.id,'job',parent)
    }
   }
  }
  const onReceipt=({usage,actualModel,actualEffort})=>{
   if(host.closed)return
   if(!sent)onSubmitted()
   input?.onReceipt({usage,actualModel,actualEffort})
   if(live.done)return
   record({replied:true,usage,actualModel,actualEffort})
  }
  const result=await host.planner.plan({...info,id,
   prompt:plan.workId&&batch>1?'只按本作品上次确认的要求继续，从最新画面接笔。':plan.prompt,
   stage:batch,total:total(plan.stages),model:model.id,effort:s.effort,
   history:plan.workId&&need?[]:previous(d),canvas,revision:r,files,onSubmitted,onReceipt,
   validate:()=>checkWriter(host,live,plan,s,d)})
  if(!sent)onSubmitted()
  if(!v.replied)onReceipt({})
  return result
 }catch(e){
  const why=/^(画师返回|累计笔迹|所选模型|无法获取|未能提取|画面版本|仅允许|单幅图片|画师身份|作品或请求|画师已停止)/.test(e.message)?e.message.slice(0,150):'未收到有效画稿，请检查连接、模型与已选参考'
  if(!sent&&!host.closed&&!live.done)record({reason:why})
  throw Error(why)
 }finally{
  input?.close()
  if(!host.closed&&!live.done)record({elapsedMs:Date.now()-t})
 }
}
async function execute(host,live,plan){
 const {docs}=host,m=host.records.get(live.j)
 let d=plan.doc,batch=0
 const project=path.join(live.dir,'手稿.json'),poster=path.join(live.dir,'画作.png')
 const commit=()=>{
  const body=JSON.stringify(d)
  save(project,body)
  m.digest=hash(body);m.documentRevision=d.revision
  host.records.save(m)
  live.set({project,documentId:d.id,documentRevision:d.revision,checkpointCount:d.strokes.length,count:d.strokes.length,width:d.width,height:d.height})
 }
 commit()
 live.checkpoint=async()=>{
  const f=await docs.render(d,{max:0})
  save(poster,asBytes(f.url));live.set({poster})
 }
 try{
  for(const [index,s] of plan.stages.entries()){
   m.stageIndex=index;m.completed=0
   for(let step=0;step<s.batches;step++){
    await live.gate()
    const layer=target(d,s.layerId)
    batch++
    live.set({phase:'查看画面 · '+s.name+' · 第 '+batch+' 批',stageIndex:index,remaining:total(plan.stages)-batch,artist:s.artist,medium:layer.medium})
    let result,failed,ended=false
    const task=live.activeRequest=request(host,live,plan,m,s,d,layer,batch,index).then(x=>{result=x},e=>{failed=e}).finally(()=>{ended=true})
    while(!ended){
     // Pause does not resend a pending turn. Hold its reply until resumed.
     if(live.pending||host.closed){
      if(host.closed&&!live.pending)live.pending='cancel'
      await live.gate()
     }
     await Promise.race([task,sleep(110)])
    }
    await live.gate()
    if(failed)throw failed
    checkWriter(host,live,plan,s,d)
    const allowed=new Set(writable(plan,d,layer).map(l=>l.id))
    const marks=result.strokes.map(v=>{
     const a=stroke(v,1000,1000)
     const layerId=v.layerId??layer.id
     check(allowed.has(layerId),'画师提交了未授权图层，本批未写入')
     target(d,layerId)
     const points=a.points.map(([x,y])=>[x/1000*d.width,y/1000*d.height])
     return {...a,points,width:Math.max(.1,Math.min(512,a.width*Math.min(d.width,d.height)/1000)),layerId,
      ...(plan.revision?.strictRegion?{clip:plan.revision.region}:{})}
    })
    check(marks.length>0&&marks.length<=200,'画师返回的笔数超出范围')
    const old=d.strokes.filter(x=>allowed.has(x.layerId))
    if(old.length&&marks.length>=old.length)check(JSON.stringify(marks.slice(0,old.length))!==JSON.stringify(old),'画师重复提交了既有笔迹')
    const n=Math.ceil(marks.length/10),end=d.strokes.length+marks.length
    for(let k=0;k<marks.length;k+=n){
     await live.gate()
     checkWriter(host,live,plan,s,d)
     const next={...d,revision:d.revision+1,strokes:d.strokes.concat(marks.slice(k,k+n))}
     const frame=await docs.render(next,{max:855})
     await live.gate()
     checkWriter(host,live,plan,s,d)
     docs.persist(next,d);docs.histories.delete(d.id);d=next
     commit()
     // Once the first valid portion is durable, the feedback has been
     // applied. Consume only this request's markers, before the next pause.
     if(plan.workId&&batch===1&&k===0&&plan.marks?.length){
      host.planner.art.received({...identity(live,plan,s,d),marked:true,attached:!!m.vision.attached})
      plan.marks=undefined
     }
     await live.step(d.strokes.length,end,'正在落笔 · '+s.name+' · '+result.phase,thumb(frame.url),d.width,d.height)
     await sleep(110)
    }
    if(plan.workId&&batch===1&&plan.marks){
     await live.gate()
     checkWriter(host,live,plan,s,d)
     host.planner.art.received({...identity(live,plan,s,d),marked:false,attached:!!m.vision.attached})
    }
    m.completed++;host.records.save(m)
    if(result.done)break
   }
  }
  await live.gate()
  live.set({phase:'导出当前合成图',remaining:0})
  await live.checkpoint()
  if(live.j.parentId){
   const prev=reg.job(live.j.parentId)
   if(prev.revision?.received&&host.records.get(prev)){
    prev.revision.childId=live.j.id;prev.phase='已交回新版本 v'+live.j.version;prev.updatedAt=Date.now();reg.save(prev.id,'job',prev)
   }
  }
 }catch(e){
  if(!live.done&&!host.closed){try{await live.checkpoint()}catch{}}
  throw e
 }
}
module.exports={start,prepare,authorize,recover,execute,thumb,owner}
