'use strict'
// Only the fixed local InkLab runtime is executable. Never load a module,
// launch arguments or an output path supplied by a renderer or a project.
const path=require('node:path'),fs=require('node:fs')
const {dialog,nativeImage,shell}=require('electron')
const {randomBytes}=require('node:crypto')
const {Records}=require('./ink-records.cjs')
const {canonical,destination}=require('./ink-paths.cjs')
const root=path.resolve(__dirname,'../ink')
const {Documents,region}=require('./ink-documents.cjs')
const {Visions}=require('./ink-vision.cjs')
const director=require('./ink-director.cjs')
const execution=require('./ink-execution.cjs')
const reg=require(path.join(root,'live','registry.cjs'))
const {sleep,Job}=require(path.join(root,'live','job.cjs'))
const keys=['id','name','engine','mode','medium','status','phase','count','total','seq','createdAt','updatedAt','version','parentId','artist','source','output','project','error','width','height','poster','speed']
const safeName=s=>String(s||'画稿').replace(/[\\/:*?"<>|\x00-\x1f\u202a-\u202e]/g,' ').trim().slice(0,80)||'画稿'
function file(f,ext){
 if(typeof f!=='string'||!(/^[A-Za-z]:[\\/]/.test(f))||f.slice(2).includes(':')||!ext.test(f))throw Error('请选择本机支持的绘画文件')
 const s=fs.lstatSync(f)
 if(!s.isFile()||s.size>384*1024*1024)throw Error('文件不可用、超过 384 MB 或已被替换')
 return canonical(f)
}
const picture=j=>file(j.poster,/\.png$/i)
const project=j=>file(j.project,/\.json$/i)
function preview(img){
 if(img.isEmpty())throw Error('作品图片不可读')
 const s=img.getSize()
 if(Math.max(s.width,s.height)>900)img=img.resize(s.width>s.height?{width:900}:{height:900})
 return 'data:image/jpeg;base64,'+img.toJPEG(87).toString('base64')
}
function checkedNumber(n,min,max){
 if(n===undefined)return
 if(!Number.isInteger(n)||n<min||n>max)throw Error('参数须在 '+min+' 至 '+max+' 范围内')
 return n
}
class Ink {
 constructor(store,owner,emit,planner,catalog){
  this.store=store;this.owner=owner;this.emit=emit;this.planner=planner
  this.catalog=catalog;this.docs=new Documents(this);this.previews=new Visions(store.workspace)
  this.writers=new Map()
  this.requests=new Map()
  this.grants=new Map()
  this.children=new Map()
  this.records=new Records(store.workspace)
  this.seen=new Map()
  this.scanTimer=setInterval(()=>this.scan(),1500)
  this.watchTimer=setInterval(()=>this.tick(),135)
  this.scanTimer.unref();this.watchTimer.unref()
 }
 authorized(j){return !!this.records.get(j)||this.grants.get(j.id)===j.token}
 view(j){
  const m=this.records.get(j)
  const authorized=this.authorized(j),active=reg.active(j)&&!j.phase.startsWith('导出')
  const canReplay=!!j.project
  const canResume=!!m&&!m.workId&&!reg.active(j)&&j.status!=='completed'&&(
   (j.engine==='oil'&&!!m.oilDigest&&!!j.checkpoint&&!!j.plan)||
   (j.planned&&m.prompt&&['failed','interrupted','revision','cancelled'].includes(j.status)&&
    (m.documentId||j.status==='revision'||j.checkpointCount>0))||
   (j.engine==='dragon'&&!j.planned&&!j.external&&j.mode==='live'&&!!j.source&&!!j.project&&j.status!=='completed'))
  const out=Object.fromEntries(keys.filter(k=>['string','number'].includes(typeof j[k])).map(k=>[k,j[k]]))
  if(m){
   const idx=m.stageIndex??0,s=m.stages?.[idx]
   Object.assign(out,{workId:m.workId,requestId:m.requestId,feedbackVersion:m.feedbackVersion,
    roomId:m.roomId,interaction:m.interaction,artistId:s?s.artistId:m.artistId,stages:m.stages,stageIndex:idx,
    documentId:m.documentId,documentRevision:m.documentRevision,vision:m.vision,remaining:j.remaining})
   if(s)out.artist=s.artist
  }
  if(j.revision)out.revision={...reg.revision(j.revision),at:j.revision.at,count:j.revision.count,received:!!j.revision.received}
  return {...out,external:!m,legacy:!m&&!j.external,authorized,canControl:active&&authorized,canSeek:active&&j.mode==='replay'&&!!j.ready,
   canRevise:active&&j.mode==='live'&&authorized&&!!(j.external||m?.planned&&!m.workId),canResume:!!canResume,canReplay}
 }
 list(){return reg.list().map(j=>this.view(j))}
 scan(){
  if(this.closed)return
  try{
   for(const j of reg.list()){
    if(this.seen.get(j.id)===j.updatedAt+'|'+j.status)continue
    this.seen.set(j.id,j.updatedAt+'|'+j.status)
    this.emit({type:'job',job:this.view(j)})
   }
  }catch{}
 }
 async request(j,key,arg){
  const child=this.children.get(j.id)
  if(child&&this.records.get(j)&&child.j.token===j.token){
   const reply=child.action(key,arg)
   if(key==='watch'&&child.j.documentRevision!=null)reply.documentRevision=child.j.documentRevision
   return reply
  }
  return reg.request(j,key,arg)
 }
 async poll(id,force=false){
  let j=reg.job(id),url
  if(reg.active(j)){
   try{
    const r=await this.request(j,'watch',force?-1:this.seq)
    if(Number.isSafeInteger(r.seq)&&Number.isSafeInteger(r.count)){
     // Never tag an older JPEG with a revision received after this watch.
     if(this.children.has(id)&&r.documentRevision!=null)j.frameRevision=r.documentRevision
     j={...j,seq:r.seq,count:r.count,total:r.total,phase:r.phase,status:r.status}
     if(typeof r.url==='string'&&/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(r.url))url=r.url
    }
   }catch{j=reg.job(id)}
  }
  if(!reg.active(j)&&j.poster&&(force||this.final!==id)){
   try{url=preview(nativeImage.createFromPath(picture(j)))}catch{}
  }
  const job=this.view(j)
  if(url&&j.frameRevision!=null)job.documentRevision=j.frameRevision
  if(id===this.current&&!this.closed){
   if(!reg.active(j))this.final=id
   if(url){this.frame=url;this.frameRevision=job.documentRevision;this.seq=j.seq}
   if(url||force||this.stamp!==j.updatedAt+'|'+j.count+'|'+j.status){
    this.emit({type:url?'frame':'job',job,url})
    this.stamp=j.updatedAt+'|'+j.count+'|'+j.status
   }
  }
  if(!url&&id===this.current&&this.frame&&this.frameRevision===job.documentRevision)url=this.frame
  return {...job,url}
 }
 async tick(){
  if(this.closed||this.busy||!this.current||this.final===this.current)return
  this.busy=true
  try{await this.poll(this.current)}catch{}finally{this.busy=false}
 }
 async watch(id){
  if(id!==null)reg.job(id)
  this.current=id;this.seq=-1;this.frame=null;this.final=null;this.stamp=null
  return id?this.poll(id,true):null
 }
 async confirm(message,detail,ok){
  const result=await dialog.showMessageBox(this.owner(),{type:'question',title:'圆桌 · 绘画',message,detail,
   buttons:['取消',ok],defaultId:0,cancelId:0,noLink:true})
  if(result.response!==1)throw Error('已取消')
 }
 async control(id,key,payload,workAccess=false){
  const j=reg.job(id)
  if(key==='authorize'){
   if(!j.external&&!this.records.get(j))throw Error('未验证的旧作仅支持观看')
   if(!this.authorized(j)){
    await this.confirm('参与修改外部绘画任务？',safeName(j.name)+'\n'+(j.source||j.id)+'\n仅授权此任务的暂停、继续、改稿和取消，关闭圆桌后失效。','参与修改')
    this.grants.set(id,j.token)
   }
   return this.view(reg.job(id))
  }
  if(!this.authorized(j))throw Error('请先授权参与修改此任务')
  if(this.records.get(j)?.workId&&!workAccess&&key==='resume')throw Error('请在作品对话中确认本次意见再继续')
  if(!['pause','resume','cancel','revise','speed'].includes(key))throw Error('未知控制操作')
  const arg=key==='revise'?reg.revision(payload):key==='speed'?payload?.speed:undefined
  if(key==='revise'){
   if(!this.view(j).canRevise)throw Error('此任务没有可接收改稿意见的画师')
   const m=this.records.get(j)
   if(m){m.requested=arg;this.records.save(m)}
  }
  await this.request(j,key,arg)
  if(!j.external&&['cancel','revise'].includes(key))this.planner?.stop(id)
  const expected={pause:'paused',resume:'running',cancel:'cancelled',revise:'revision'}[key]
  for(let i=0;i<160;i++){
   const now=reg.job(id)
   if(now.status===expected||!reg.active(now)||key==='speed'&&now.speed===arg)return this.poll(id,true)
   await sleep(75)
  }
  throw Error('请求已发出，绘制边界尚未确认，请留意任务状态。')
 }
 async seek(id,count){
  const j=reg.job(id)
  if(!this.authorized(j)||!this.view(j).canSeek||!Number.isInteger(count)||count<0||count>j.total)throw Error('请在已就绪的轨迹回放中选择笔数')
  await this.request(j,'seek',count)
  for(let i=0;i<160;i++){
   await sleep(40)
   const now=reg.job(id)
   if(now.count===count&&now.status==='paused')return this.poll(id,true)
   if(!reg.active(now))break
  }
  throw Error('尚未到达该笔，请核对回放位置')
 }
 async start(input){
  const {engine,source,parentId}=input
  if(!['oil','poster','dragon','replay'].includes(engine))throw Error('请选择绘画引擎')
  if(parentId!=null&&!this.records.get(reg.job(parentId)))throw Error('外部项目请由原画师开启新版本')
  if(source==='sample')throw Error('示例入口已移除，请打开已有作品或新建画布')
  const planned=source==='codex'&&engine==='dragon'
  const src=planned?'codex':file(this.store.verify(source).path,/\.(json|png|jpg|jpeg|webp)$/i)
  if(['dragon','replay'].includes(engine)&&!planned&&!/\.json$/i.test(src))throw Error('龙墨仅接受笔迹工程 JSON')
  if(!planned&&src.toLowerCase()===path.join(root,'live','examples','moon.json').toLowerCase())throw Error('旧版示例仅供原作业恢复')
  const name=safeName(input.name||(planned?'原创新作':path.parse(src).name))
  const artist=typeof input.artist==='string'?safeName(input.artist):undefined
  const q={engine,source:src,name,artist,parentId,...director.owner(input)}
  if(engine==='oil'){
   if(input.medium!=null&&!['oil','ink','watercolor','pastel','charcoal','hatching','pointillism','woodcut'].includes(input.medium))throw Error('未知媒材')
   q.medium=input.medium;q.longEdge=checkedNumber(input.longEdge,512,5000);q.budget=checkedNumber(input.budget,2000,500000)
  }
  if(engine==='poster'){
   if(input.text!=null&&(typeof input.text!=='string'||input.text.length>600))throw Error('请输入不超过 600 字的题字')
   if(!/\.json$/i.test(src)&&!input.text?.trim())throw Error('底图需要配合题字文字')
   q.text=input.text
  }
  if(planned){
   if(!this.planner||typeof input.prompt!=='string'||!input.prompt.trim()||input.prompt.length>6000)throw Error('请填写画师创作要求')
   for(const value of [input.model,input.effort])if(value!=null&&(typeof value!=='string'||value.length>160||/[\r\n]/.test(value)))throw Error('模型参数无效')
   return director.start(this,q,input)
  }
  return this.launch(q)
 }
 input(p){return this.previews.input(this,p)}
 vision(work,id){return this.previews.read(work,id)}
 favorite(work,id,keep){return this.previews.favorite(work,id,keep)}
 draw(p){
  return this.once(p,async()=>{
   const {q,plan}=director.prepare(this,p)
   if(this.writers.has(plan.doc.id))throw Error('已有画师在此作品上，请先处理当前作业')
   await director.authorize(this,plan,false)
   return this.launch(q,plan)
  })
 }
 once(p,fn){
  if(!p?.workId||!p.requestId)throw Error('缺少作品或请求编号')
  const key=JSON.stringify([p.workId,p.requestId])
  if(this.requests.has(key))return this.requests.get(key).then(j=>this.view(reg.job(j.id)))
  const found=this.list().find(j=>j.workId===p.workId&&j.requestId===p.requestId)
  if(found)return Promise.resolve(found)
  const task=(async()=>fn())()
  this.requests.set(key,task)
  task.then(({id})=>{
   // A resumed watch result can carry a JPEG. Retain only the identifier.
   this.requests.set(key,Promise.resolve({id}))
   if(this.requests.size>256)this.requests.delete(this.requests.keys().next().value)
  },()=>this.requests.delete(key))
  return task
 }
 async hold(id,version){
  const live=this.children.get(id)
  const m=live&&this.records.get(live.j)
  if(!live||!m?.workId||this.writers.get(m.documentId)!==id||live.done)throw Error('当前没有由此作品控制的绘制作业')
  if(Number.isSafeInteger(version)&&version>m.feedbackVersion)live.changed=true
  live.barrier=(live.barrier||0)+1
  if(live.j.status==='paused')return this.view(live.j)
  // Set the barrier synchronously, before any asynchronous lock/IPC wait.
  if(live.pending!=='pause')return this.control(id,'pause',undefined,true)
  for(let n=0;n<200&&live.pending==='pause';n++)await sleep(60)
  if(live.j.status!=='paused')throw Error('尚未收到画师的暂停回执')
  return this.view(live.j)
 }
 continue(id,p){
  const resume=async()=>{
   const live=this.children.get(id)
   const m=live&&this.records.get(live.j)
   if(!live||!m?.workId||m.workId!==p.workId||m.documentId!==p.documentId||m.artistId!==p.artistId||this.writers.get(m.documentId)!==id)
    throw Error('不能接续其他作品或画师的在途作业')
   if(live.pending==='pause')await this.hold(id,p.feedbackVersion)
   if(live.j.status!=='paused'||live.replacing)throw Error('请等待暂停确认，不要重复继续')
   this.docs.get(m.documentId,p.revision)
   // A selection is part of the writer's authorization. Even an empty
   // continuation must discard pending marks when the mask has changed.
   const rect=region(p.region)
   const sameArea=JSON.stringify(rect)===JSON.stringify(m.revision?.region)&&
    !!p.strictRegion===!!m.revision?.strictRegion
   const sameSettings=sameArea&&!!p.strokesOnly===!!m.strokesOnly&&!p.stages?.length
   const sameOpinion=p.changed===false||p.changed==null&&(!p.prompt||p.prompt===m.prompt)
   if(!live.changed&&sameOpinion&&sameSettings&&!p.marks?.length&&p.feedbackVersion===m.feedbackVersion&&m.documentRevision===p.revision)
    return this.control(id,'resume',undefined,true)
   if(p.requestId===m.requestId)throw Error('修改意见请使用新的请求编号')
   const {plan,q}=director.prepare(this,p)
   const changed=live.barrier
   await director.authorize(this,plan,false)
   this.docs.get(m.documentId,p.revision)
   if(live.replacing||live.j.status!=='paused'||changed!==live.barrier)throw Error('作业或批注状态已变化，请重新确认')
   this.ensureCurrent(plan)
   live.replacing=true
   // Old marks are discarded on cancellation and can never be attached to
   // the new opinion. Await actual release before reusing the artist thread.
   const closed=await this.control(id,'cancel',undefined,true)
   if(closed.status!=='cancelled')throw Error('未确认旧作业已停止，请核对进度')
   for(let n=0;n<200&&this.children.has(id);n++)await sleep(60)
   if(this.children.has(id))throw Error('原画师仍在结束上一次请求，未发起新绘制')
   this.docs.get(m.documentId,p.revision)
   return this.launch({...q,parentId:id},plan)
  }
  const live=this.children.get(id)
  return live&&this.records.get(live.j)?.requestId===p.requestId?resume():this.once(p,resume)
 }
 ensureCurrent(plan){
  if(plan?.workId&&this.planner.art?.canCommit?.({workId:plan.workId,artistId:plan.stages[0].artistId,
    feedbackVersion:plan.feedbackVersion,requestId:plan.requestId})!==true)
   throw Error('作品、画师或意见已变化，未启动旧请求')
 }
 async launch(q,plan){
  this.ensureCurrent(plan)
  if(this.closed||this.children.size>=6)throw Error('请先关闭其他绘制或回放任务')
  if(plan&&this.writers.has(plan.doc.id))throw Error('已有画师正在修改此作品，请先暂停并提交反馈，或停止原作业')
  if(plan)this.docs.get(plan.doc.id,plan.doc.revision)
  const id=reg.allocate(),token=randomBytes(32).toString('hex')
  this.records.begin({...q,id},token,plan)
  const replay=q.engine==='replay'
  const live=new Job({mode:replay?'replay':'live',engine:replay?'dragon':q.engine,source:q.source,
    name:q.name,medium:q.medium||({poster:'poster',oil:'oil'})[q.engine]||'dragon',speed:1,planned:!!plan},{...q,id,token})
  this.children.set(id,live)
  if(plan)this.writers.set(plan.doc.id,id)
  let problem
  live.run(()=>plan?director.execute(this,live,plan):execution.execute(this,live,q))
   .catch(e=>{problem=e}).finally(async()=>{
    this.planner?.stop(id)
    await live.activeRequest
    this.children.delete(id)
    if(plan&&this.writers.get(plan.doc.id)===id)this.writers.delete(plan.doc.id)
    try{this.records.finish(live.j)}catch{}
    this.scan()
   })
  for(let i=0;i<80;i++){
   await sleep(35)
   if(live.j.updatedAt)return this.view(live.j)
   if(problem)throw problem
  }
  throw Error('绘制引擎尚未就绪，请在实时任务中查看')
 }
 async resume(id,options={}){
  const j=reg.job(id),m=this.records.get(j)
  if(!m)throw Error('外部项目或未验证的旧手稿仅可回放，请由原画师续画')
  if(!this.view(j).canResume)throw Error('当前没有可恢复的检查点')
  const name=safeName(j.name),parentId=j.id
  if(j.planned)return director.recover(this,j,m,options)
  if(j.engine==='oil'){
   if(j.plan!==path.join(reg.folder(id),'笔迹.json')||j.checkpoint!==path.join(reg.folder(id),'.oilink-state-v1.gz'))throw Error('检查点路径异常')
   return this.launch({engine:'oil',medium:'oil',source:file(j.plan,/\.json$/i),name,parentId,resume:true})
  }
  return this.launch({engine:'dragon',source:file(j.source,/\.json$/i),name,parentId,resume:true,offset:j.checkpointCount})
 }
 async export(id){
  const j=reg.job(id)
  const png=!!j.poster
  const url=png?null:(await this.poll(id,true)).url
  if(!png&&!url)throw Error('尚无可导出的画面')
  const ext=png?'png':'jpg'
  const save=await dialog.showSaveDialog(this.owner(),{title:png?'导出原图':'保存当前预览',defaultPath:safeName(j.name)+'.'+ext,
   filters:[{name:'作品图像',extensions:[ext]}],properties:['showOverwriteConfirmation']})
  if(save.canceled||!save.filePath)return false
  save.filePath=destination(save.filePath)
  if(path.extname(save.filePath).toLowerCase()!=='.'+ext)throw Error('文件扩展名不匹配')
  if(png)await fs.promises.copyFile(picture(j),save.filePath)
  else await fs.promises.writeFile(save.filePath,Buffer.from(url.split(',')[1],'base64'))
  return true
 }
 actions(){
  return {
   inkStudio:(op,p={})=>{
    if(op==='vision'){
     const j=reg.job(p.jobId)
     if(!this.records.get(j))throw Error('只能查看本机委托的画师输入')
     const m=this.records.get(j)
     const last=this.vision(m.workId||m.documentId||j.id)
     return last.vision?.jobId===j.id?last:{vision:this.view(j).vision}
    }
    if(op==='resume')return this.resume(p.jobId,p)
    if(['packInfo','pack','unpack'].includes(op))return require('./ink-transfer.cjs').transfer(this,op,p)
    return this.docs.invoke(op,p)
   },
   inkList:()=>this.list(),inkWatch:id=>this.watch(id),inkStart:q=>this.start(q),
   inkControl:(id,key,payload)=>this.control(id,key,payload),inkSeek:(...args)=>this.seek(...args),
   inkResume:id=>this.resume(id),
   inkReplay:id=>{
    const j=reg.job(id)
    if(j.mode==='replay'&&j.parentId)return this.launch({engine:'replay',name:safeName(j.name),source:project(j),parentId:j.parentId})
    return this.launch({engine:'replay',name:safeName(j.name),source:project(j),parentId:id})
   },
   inkFork:(id,count)=>{
    const j=reg.job(id)
    const source=j.mode==='replay'&&this.records.get(j)&&j.parentId?reg.job(j.parentId):j
    if(!this.authorized(source)||!this.records.get(source)&&source.status==='revision')throw Error('外部作品请先授权参与修改，已提交改稿的作品需交回原画师。')
    if(!Number.isInteger(count)||count<0||count>j.count&&count>j.total)throw Error('请选择有效笔数')
    return this.launch({engine:'dragon',name:safeName(j.name),source:project(j),parentId:id,limit:count})
   },
   inkReveal:id=>{const j=reg.job(id);shell.showItemInFolder(j.poster?picture(j):project(j))},
   inkExport:id=>this.export(id),
   inkAttachment:id=>{
    const j=reg.job(id)
    if(j.status!=='completed'||j.mode!=='live')throw Error('请选择已完成的作品')
    return this.store.remember(picture(j))
   }
  }
 }
 close(){
  if(this.closed)return
  this.closed=true
  clearInterval(this.scanTimer);clearInterval(this.watchTimer)
  this.grants.clear();this.previews.close()
  for(const [id,child] of this.children){
   this.planner?.stop(id)
   if(reg.active(child.j)){
    child.done=true
    try{child.set({status:'interrupted',phase:'圆桌已关闭，保留最后提交的笔迹'})}catch{}
   }
   child.sheet?.close()
   child.server?.close()
  }
  this.docs.close()
 }
}
module.exports={Ink}
