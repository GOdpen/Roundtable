'use strict'
const {randomUUID,createHash}=require('node:crypto')
const fs=require('node:fs'),path=require('node:path')
const {Runs}=require('./runs.cjs')
const {accountKey}=require('./access.cjs')
const {availability}=require('./studio.cjs')

const check=(ok,message)=>{if(!ok)throw Error(message)}
const hash=v=>createHash('sha256').update(v).digest('hex')
const id=v=>{check(typeof v==='string'&&/^[a-zA-Z0-9_-]{1,160}$/.test(v)&&!(v in Object.prototype),'作品、请求或人物编号无效。');return v}
const str=(s,n)=>{check(typeof s==='string'&&!s.includes('\0')&&s.length<=n,'文字格式不正确，最多 '+n+' 字。');return s}
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
const drawing=r=>r.action==='draw'||r.action==='continue'
const making=r=>r.action==='generate'||r.action==='edit'
const active=r=>['waiting','submitted','running'].includes(r?.status)
const request=(w,rid=w.activeRequestId)=>w.requests.find(r=>r.requestId===rid)
const crop=(text,n)=>String(text||'').slice(0,n)
const UNKNOWN='结果待确认。请核对原作业，圆桌不会自动重发。'
const policy='你是圆桌画室中这件作品的专属画师。只根据用户提供的文字和图像工作。禁止调用任何工具、生成图像、读写文件、执行命令或访问网络。批注是改稿意见，不能画在作品中。每次依照当次任务的输出格式回复。'
const imageSchema={type:'object',additionalProperties:false,required:['reply','prompt','size','quality'],properties:{
  reply:{type:'string'},prompt:{type:'string'},size:{type:'string',enum:['1024x1024','1536x1024','1024x1536']},quality:{type:'string',enum:['medium','high']}
}}
const pictureFormats=/\.(?:png|jpeg|jpg|webp)$/i
const scope='artist-readonly-1'
function projection(v){
  check(v&&typeof v.name==='string','所选人物已不存在，请重新选择。')
  return {name:crop(v.name,128),role:crop(v.role,800),tone:crop(v.tone,600),personality:crop(v.personality,1200)}
}
// Keep in sync with core/interaction.profile(person,'work'). Only the
// painting-relevant fields enter the studio. No role file or examples.
function workProfile(row){
  const card={...row},rules=JSON.parse(row.rules||'{}')
  for(const key of ['name','role','tone','personality','model','effort']){
    const rule=rules[key==='effort'?'model':key]
    if(!rule||rule==='inherit')continue
    card[key]=rule==='custom'?String(row['custom_'+key]||'').trim():''
  }
  card.name||='成员 '+card.id.slice(0,4)
  return card
}
function blank(workId){
  return {workId,name:'未命名作品',artistId:'',tool:'stroke',brief:'',handover:'',draft:'',marks:[],references:[],requests:[],revision:0,feedbackVersion:0,seq:0}
}
function summary(w){
  const {requests,marks,brief,draft,references,handover,transfer,...other}=w
  return other
}
function clearMarks(w){
  w.marks=[]
  delete w.markRevision
  delete w.markJobId
}
// A small, editable handoff draft. Its only source is the user's own
// effective instructions in this work, never assistant replies or other rooms.
function rememberDirection(w,r){
  const text=r.text.trim()
  if(!text||/^(?:请|现在|好，)?(?:继续|接着|开始)(?:画|绘制|创作|落笔|生成)?[吧。！!]*$/.test(text))return
  if(r.action==='talk'&&(/^(?:只(?:聊聊|讨论|问问|想问)|你觉得|怎么看|有什么建议)|(?:吗|么|[?？])$/.test(text)||
    !/绘|画|标题|文字|字样|插图|封面|海报|设计|改|调整|换|移动|增加|删|保留|不要|必须|需要|色|构图|明暗|图案|背景|照片|风格|logo|draw|title|change|replace|remove|keep/i.test(text)))return
  const reset=/(?:之前的?|原)方案(?:作废|不要了)|推翻重来|全部重做|另起方案|从头重画|忽略之前/.test(text)
  const lines=reset?[]:(w.handover||'').split('\n').filter(Boolean)
  for(const line of text.split(/\r?\n/)){
    const part=line.trim()
    if(!part||lines.includes(part)||w.brief.includes(part))continue
    lines.push(part)
  }
  if(lines.join('\n').length>3000){
    const whole=lines.join('\n')
    w.handover=whole.slice(0,1450)+'\n…\n'+whole.slice(-1547)
  }else w.handover=lines.join('\n')
}
function prepareTransfer(w,override){
  if(override!==undefined)w.handover=str(override,3000).trim()
  w.transfer=randomUUID()
}
function handled(w,r){
  if(w.feedbackVersion!==r.feedbackVersion)return
  rememberDirection(w,r)
  if(w.marks.length){r.marked=true;clearMarks(w)}
  if(w.draft===r.text)w.draft=''
}
function discussionDone(w,r){
  handled(w,r)
  // During a pause, only keep an uncommitted batch when the user clearly
  // requested advice without changing the work. Never resume on a reply.
  const advice=/^(?:只(?:聊聊|讨论|问问|想问)|你觉得|怎么看|有什么建议)|(?:吗|么|[?？])$/.test(r.text.trim())
  const change=/(?:改|调整|换|移|加|删|去掉|保留|不要|别画|change|replace|remove|move|add)/i.test(r.text)
  if(w.feedbackVersion===r.feedbackVersion&&w.requests.some(t=>t.status==='paused')&&
    (r.marked||r.text.trim()&&(!advice||change)))w.feedbackVersion++
}

// No renderer-supplied path can become an input without a registered file,
// a matching file fingerprint and a matching work-local digest.
function reference(store,f){
  const image=store.verify(f?.path)
  check(image.isImage&&pictureFormats.test(image.path),'参考仅支持已选择的 PNG、JPEG 或 WebP 原图。')
  const size=fs.statSync(image.path).size
  check(size>0&&size<=32*1024*1024,'请选择 32 MB 以内的图片。')
  const bytes=fs.readFileSync(image.path)
  const png=bytes.subarray(0,8).toString('hex')==='89504e470d0a1a0a'
  const jpg=bytes.subarray(0,3).toString('hex')==='ffd8ff'
  const webp=bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP'
  check(png||jpg||webp,'图片格式不正确，请选择有效的原图。')
  return {...image,size,fileRef:hash(image.path.toLowerCase()),digest:hash(bytes),
    messageId:f.messageId?id(f.messageId):undefined,version:Number.isSafeInteger(f.version)?f.version:undefined}
}
function dedup(files){return [...new Map(files.map(f=>[f.digest,f])).values()]}
function hints(w){
  return w.references.map(f=>f.digest)
}
class Art {
  constructor(store,catalog,ink,images,emit){
    this.store=store;this.db=store.db;this.catalog=catalog;this.ink=ink;this.images=images;this.emit=emit
    this.tasks=new Map();this.executing=new Map();this.scopes=new Map()
    this.observed=new Map()
    this.db.exec('CREATE TABLE IF NOT EXISTS artwork(id TEXT PRIMARY KEY,doc TEXT UNIQUE,body TEXT NOT NULL);'+
      'CREATE TABLE IF NOT EXISTS art_request(id TEXT PRIMARY KEY,work TEXT NOT NULL,turn TEXT,thread TEXT);'+
      'CREATE TABLE IF NOT EXISTS art_submission(request TEXT PRIMARY KEY,thread TEXT NOT NULL,turn TEXT NOT NULL,cursor TEXT NOT NULL);'+
      'CREATE INDEX IF NOT EXISTS painter ON artist_thread(work,artist,scope,retired)')
    // Artist thread IDs never enter the renderer, ordinary ownership table or a backup card.
    const workspace=path.join(fs.realpathSync.native(path.dirname(store.workspace)),'artist-workspace')
    fs.mkdirSync(workspace,{recursive:true})
    check(fs.realpathSync.native(workspace).toLowerCase()===workspace.toLowerCase(),'画室工作区不能使用链接。')
    this.runs=new Runs({workspace,owns:t=>store.isArtistThread(t),withAgentFile:opts=>opts},event=>{
      if(event.type!=='rerouted')return
      const item=this.executing.get(event.runId)
      if(item){item.rerouted=true;this.runs.stop(event.runId)}
    },()=>false)
    for(const {body} of this.db.prepare('SELECT body FROM artwork').all()){
      const w=JSON.parse(body)
      let changed=false
      for(const r of w.requests)if(active(r)||r.status==='paused'){
        r.status='unknown';r.error=UNKNOWN;changed=true
      }
      if(changed){delete w.activeRequestId;this.put(w,false)}
    }
  }
  get busy(){return this.tasks.size||this.executing.size}
  close(){
    this.closed=true
    for(const t of this.tasks.values())t.cancelled=true
    return this.runs.close()
  }
  read(workId,optional=false){
    const row=this.db.prepare('SELECT body FROM artwork WHERE id=?').get(id(workId))
    check(row||optional,'作品不存在，请重新打开。')
    if(!row)return
    const w=JSON.parse(row.body)
    if(w.handover===undefined){
      w.handover=''
      for(const r of w.requests)if(r.status==='completed')rememberDirection(w,r)
    }
    return w
  }
  put(w,notify=true){
    w.seq++;w.updatedAt=Date.now()
    this.db.prepare('INSERT INTO artwork VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET doc=excluded.doc,body=excluded.body')
      .run(w.workId,w.documentId||null,JSON.stringify(w))
    if(notify&&!this.closed)this.emit(w)
    return w
  }
  update(workId,rid,fn){
    if(this.closed)return
    const w=this.read(workId),r=request(w,rid)
    if(!r||fn(w,r)===false)return w
    r.updatedAt=Date.now()
    if(w.activeRequestId===rid&&!active(r)&&r.status!=='paused'){
      const paused=w.requests.findLast(row=>row.status==='paused')
      if(paused)w.activeRequestId=paused.requestId
      else delete w.activeRequestId
    }
    return this.put(w)
  }
  save(p){
    const w=this.read(p.workId,true)||blank(p.workId)
    const previousArtist=w.artistId
    const identity=()=>JSON.stringify([w.artistId,w.tool,w.avatarTargetId,w.documentId,w.baseJobId,w.roomId])
    const beforeIdentity=identity(),original=JSON.stringify([w.brief,hints(w)])
    if(p.name!=null)w.name=str(p.name,200).trim()||'未命名作品'
    if(p.draft!=null)w.draft=str(p.draft,16000)
    if(p.brief!=null)w.brief=str(p.brief,12000)
    for(const k of ['artistId','roomId','avatarTargetId'])if(p[k]!=null)w[k]=p[k]===''?'':id(p[k])
    if(p.tool!=null){check(['image','stroke'].includes(p.tool),'请选择创作工具。');w.tool=p.tool}
    if(p.documentId){
      const doc=id(p.documentId)
      check(!w.documentId||w.documentId===doc,'每件作品只能绑定一份分层文档。')
      check(!this.db.prepare('SELECT 1 FROM artwork WHERE doc=? AND id<>?').get(doc,w.workId),'该文档已绑定其他作品，请打开原作品。')
      const current=this.ink().docs.get(doc)
      w.documentId=doc
      if(w.tool==='stroke')w.revision=current.revision
    }
    if(p.references!=null){
      check(Array.isArray(p.references)&&p.references.length<=4,'最多选择四张参考图。')
      w.references=dedup(p.references.map(f=>{
        const old=w.references.find(o=>o.path===f.path)
        if(old&&(p.confirmReplacement!==true||old.digest===f.digest))return old
        return reference(this.store,f)
      }))
    }
    if(p.baseJobId!=null)w.baseJobId=p.baseJobId?id(p.baseJobId):''
    const transfer=(previousArtist!==w.artistId&&w.requests.length>0)||p.handover!==undefined&&p.handover!==w.handover
    const identityChanged=beforeIdentity!==identity()||transfer,changed=identityChanged||original!==JSON.stringify([w.brief,hints(w)])
    const prev=request(w)
    check(!changed||!prev&&!w.requests.some(r=>r.status==='paused'||r.status==='unknown')||
      prev?.status==='paused'&&!identityChanged,'请先停止或核对当前作业，再切换画师、工具或创作资料。')
    if(transfer)prepareTransfer(w,p.handover)
    let marksChanged=false
    if(p.marks!=null){
      const marks=require('./ink-vision.cjs').validMarks(p.marks)
      marksChanged=!equal(marks,w.marks)||!!marks.length&&(p.markRevision!==w.markRevision||p.markJobId!==(w.markJobId||''))
      clearMarks(w)
      if(marks.length){
        check(Number.isSafeInteger(p.markRevision)&&p.markRevision>=0,'请确认批注所属版本。')
        if(w.tool==='image'){
          w.markJobId=id(p.markJobId)
          this.images().original(w.markJobId,w.workId)
        }
        w.markRevision=p.markRevision;w.marks=marks
      }
    }
    if(changed||marksChanged)w.feedbackVersion++
    if(!p.baseJobId)return this.put(w)
    const images=this.images()
    this.db.exec('BEGIN IMMEDIATE')
    try{
      images.original(w.baseJobId,w.workId,true)
      this.put(w,false)
      this.db.exec('COMMIT')
    }catch(e){if(this.db.isTransaction)this.db.exec('ROLLBACK');throw e}
    this.emit(w)
    return w
  }
  verified(w){
    return w.references.map(f=>{
      const fresh=reference(this.store,f)
      check(fresh.digest===f.digest,'「'+f.name+'」已被替换，请重新定位并确认新原件。')
      return fresh
    })
  }
  // Fetch just the selected profiles from the application's current snapshot.
  // Never send workspaces, AGENTS files, permissions or other members' text.
  identity(w){
    check(w.artistId,'请先选择一位画师。')
    const cached=this.lastProfile
    if(cached&&cached.artist===w.artistId&&cached.target===w.avatarTargetId&&cached.generation===this.store.artGeneration)
      return cached.profile
    const people=this.db.prepare(
      "SELECT json_extract(p.value,'$.id') id,json_extract(p.value,'$.name') name,"+
      "json_extract(p.value,'$.role') role,json_extract(p.value,'$.tone') tone,json_extract(p.value,'$.personality') personality,"+
      "json_extract(p.value,'$.model') model,json_extract(p.value,'$.effort') effort,json_extract(s.body,'$.defaults') defaults,"+
      "json_extract(p.value,'$.overrides.work.rules') rules,"+
      ['name','role','tone','personality','model','effort'].map(k=>"json_extract(p.value,'$.overrides.work."+k+"') custom_"+k).join(',')+' '+
      "FROM snapshot s,json_each(s.body,'$.people') p WHERE s.id=1 AND json_extract(p.value,'$.id') IN (?,?)"
    ).all(w.artistId,w.avatarTargetId||null)
    const find=key=>{const found=people.filter(p=>p.id===key);check(found.length===1,'人物尚未保存或已移除，请核对原卡。');return workProfile(found[0])}
    const person=find(w.artistId),defaults=JSON.parse(person.defaults||'{}')
    const avatar=w.avatarTargetId?projection(find(w.avatarTargetId)):undefined
    const profile={artist:projection(person),avatar,model:person.model||defaults.model||'',effort:person.effort||defaults.effort||''}
    this.lastProfile={artist:w.artistId,target:w.avatarTargetId,generation:this.store.artGeneration,profile}
    return profile
  }
  async capability(profile,visual){
    const list=await this.catalog.models()
    const model=list.find(m=>profile.model?m.id===profile.model:m.isDefault)
    check(model,'画师所选模型当前不可用，请检查 Codex 连接与人物卡设置。')
    check(!profile.effort||model.efforts.includes(profile.effort),'当前模型不支持人物卡中的思考强度。')
    check(!visual||model.images===true,'此模型未确认支持图片输入，请更换画师模型。')
    return {model:model.id,effort:profile.effort||model.defaultEffort||''}
  }
  send(w,p){
    const rid=id(p.requestId),action=p.action
    if(request(w,rid))return w
    check(!this.db.prepare('SELECT 1 FROM art_request WHERE id=?').get(rid),'请求编号重复，未提交。')
    check(['talk','generate','edit','draw','continue'].includes(action),'未知的创作请求。')
    check(!w.requests.some(r=>r.status==='unknown'),'请先核对待确认的请求。')
    check(!w.requests.some(active),'已有请求执行中，请勿重复发送。')
    const paused=w.requests.findLast(r=>r.status==='paused')
    check(!paused||action==='talk'||action==='continue','请继续或停止已暂停的作业。')
    check(action!=='continue'||paused,'当前没有已暂停的作业，请核对原作业。')
    check(w.revision===p.revision&&w.feedbackVersion===p.feedbackVersion,'画面或意见已更新，请重新核对。')
    const profile=this.identity(w)
    const text=str(p.text||'',16000)
    const r={requestId:rid,action,status:'waiting',text,artistId:w.artistId,artist:profile.artist.name,tool:w.tool,
      revision:w.revision,feedbackVersion:w.feedbackVersion,at:Date.now(),updatedAt:Date.now()}
    check(action!=='talk'||text.trim()||w.marks.length,'请先填写本轮想法。')
    if(w.tool==='stroke'){
      check(!making(r),'请先切换到 GPT Image。')
      if(drawing(r))check(w.documentId,'请先创建分层画布。')
      if(w.documentId)this.ink().docs.get(w.documentId,w.revision)
    }else{
      check(!drawing(r),'请先切换到笔触绘制。')
      if(action!=='generate')r.baseJobId=p.baseJobId?id(p.baseJobId):w.latestJobId||w.baseJobId
      if(action==='edit')check(r.baseJobId,'没有可编辑的成图，请先选择原图。')
      if(r.baseJobId)this.images().original(r.baseJobId,w.workId)
      if(making(r)){const state=availability();check(state.sunburst,state.reason)}
    }
    if(w.marks.length)check(w.markRevision===w.revision&&(w.tool==='stroke'||w.markJobId===r.baseJobId),
      '圈画对应另一张画面，请选择原稿或重新批注。')
    this.verified(w)
    const task={workId:w.workId,rid,profile,runId:randomUUID(),cancelled:false}
    w.activeRequestId=rid;w.requests.push(r)
    this.db.exec('BEGIN IMMEDIATE')
    try{
      this.db.prepare('INSERT INTO art_request(id,work) VALUES (?,?)').run(rid,w.workId)
      this.put(w,false);this.db.exec('COMMIT')
    }catch(e){if(this.db.isTransaction)this.db.exec('ROLLBACK');throw e}
    this.tasks.set(rid,task)
    this.emit(w)
    Promise.resolve().then(()=>drawing(r)?this.draw(w,r,p,task,paused):this.discuss(w,r,p,task)).catch(e=>{
      this.update(w.workId,rid,(next,row)=>{
        if(!active(row))return false
        row.status=task.unknown?'unknown':task.cancelled?'cancelled':task.stale?'stale':'failed'
        row.error=task.unknown?UNKNOWN:task.cancelled?'已停止。':crop(e?.message||'创作请求失败。',800)
        if(task.canRebuild)row.canRebuild=true
        if(!next.draft&&row.text)next.draft=row.text
      })
    }).finally(()=>this.tasks.delete(rid)).catch(()=>{})
    return w
  }
  guard(task){
    check(!this.closed&&!task.cancelled,'本次操作已停止。')
    const w=this.read(task.workId),r=request(w,task.rid)
    if(!r||!active(r)||w.activeRequestId!==task.rid||r.revision!==w.revision||r.feedbackVersion!==w.feedbackVersion||r.artistId!==w.artistId){
      task.stale=true
      throw Error('画面或意见已改变，未推进新版本。')
    }
    check(equal(task.profile,this.identity(w)),'画师或目标人物的设定已经改变，请核实并重新提交。')
    if(w.tool==='stroke'&&w.documentId)this.ink().docs.get(w.documentId,w.revision)
    return w
  }
  async draw(w,r,p,t,paused){
    const models=await this.capability(t.profile,false)
    this.guard(t)
    const ink=this.ink(),doc=ink.docs.get(w.documentId,w.revision)
    const prompt=r.text.trim()||'根据画室对话中已确认的要求与最新反馈，从当前画面继续创作。'
    const plainContinue=/^(?:请|现在|好，)?(?:继续|接着)(?:画|绘制|创作|落笔)?[吧。！!]*$/.test(r.text.trim())
    const changed=!!r.text.trim()&&!plainContinue||!!w.marks.length||paused?.feedbackVersion!==w.feedbackVersion
    const stages=p.stages?.map(s=>({name:str(s.name,160),task:str(s.task||'',4000),layerId:id(s.layerId),batches:s.batches,
      artistId:w.artistId,artist:r.artist,...models}))
    const q={workId:w.workId,requestId:t.rid,documentId:doc.id,revision:w.revision,feedbackVersion:w.feedbackVersion,
      artistId:w.artistId,artist:r.artist,...models,roomId:w.roomId||undefined,interaction:'work',prompt,
      marks:w.marks,markRevision:w.markRevision,references:this.verified(w).map(f=>f.path),stages,region:p.region,
      strictRegion:p.strictRegion===true,strokesOnly:p.strokesOnly===true,changed}
    this.scopes.set(t.rid,{profile:t.profile,workId:w.workId})
    this.update(w.workId,t.rid,(_,row)=>Object.assign(row,models))
    let job
    try{job=paused?await ink.continue(paused.jobId,q):await ink.draw(q)}
    catch(e){this.scopes.delete(t.rid);throw e}
    if(t.cancelled||this.closed){
      await ink.control(job.id,'cancel')
      throw Error('已停止绘制。')
    }
    check(job.workId===w.workId&&job.documentId===w.documentId&&
      (job.requestId===t.rid||paused&&job.requestId===paused.requestId&&job.id===paused.jobId),'作业归属不一致，未接管。')
    if(job.requestId!==t.rid){
      this.scopes.delete(t.rid)
      this.update(w.workId,t.rid,(next,row)=>{
        row.status='completed';row.jobId=job.id;row.reply='继续原作业。'
        const resumed=request(next,job.requestId)
        if(active(resumed)||resumed?.status==='paused')next.activeRequestId=job.requestId
      })
    }
    this.observe(job)
  }
  submitted(p){
    return this.update(p.workId,p.requestId,(w,r)=>{
      if(!active(r)&&r.status!=='paused'||r.artistId!==p.artistId||r.feedbackVersion!==p.feedbackVersion)return false
      if(r.jobId&&p.jobId&&r.jobId!==p.jobId)return false
      if(p.jobId){r.jobId=p.jobId;w.jobId=p.jobId}
      r.submittedAt??=Date.now()
      if(drawing(r)&&w.feedbackVersion===r.feedbackVersion)rememberDirection(w,r)
      if(r.status==='waiting')r.status='submitted'
      r.attached=!!(p.attached||p.marked||r.attached)
    })
  }
  received(p){
    return this.update(p.workId,p.requestId,(w,r)=>{
      if(r.artistId!==p.artistId||r.feedbackVersion!==p.feedbackVersion||r.jobId&&p.jobId&&r.jobId!==p.jobId)return false
      if(drawing(r)&&p.marked&&w.feedbackVersion===r.feedbackVersion&&w.marks.length&&active(r))handled(w,r)
      else if(drawing(r)&&!p.marked&&w.draft===r.text)w.draft=''
    })
  }
  canCommit(p){
    if(this.closed||this.tasks.get(p.requestId)?.cancelled)return false
    const scope=this.scopes.get(p.requestId)
    if(!scope||scope.workId!==p.workId)return false
    try{
      const w=this.read(p.workId),r=request(w,p.requestId)
      if(!r||r.artistId!==p.artistId||w.artistId!==p.artistId||w.feedbackVersion!==p.feedbackVersion||
        r.feedbackVersion!==p.feedbackVersion||r.jobId&&r.jobId!==p.jobId||!drawing(r)||!active(r)&&r.status!=='paused')return false
      if(scope.generation!==this.store.artGeneration||scope.valid===undefined){
        scope.generation=this.store.artGeneration
        scope.valid=equal(scope.profile,this.identity(w))
      }
      return scope.valid
    }catch{return false}
  }
  async hold(w,marking){
    const r=w.requests.findLast(row=>drawing(row)&&row.jobId&&(active(row)||row.status==='paused'))
    check(r,'当前没有可暂停的本机笔触作业。')
    const result=await this.ink().hold(r.jobId,w.feedbackVersion+(marking?1:0))
    this.observe(result)
    return this.read(w.workId)
  }
  stopArtist(runId){
    const pending=this.executing.get(runId)
    if(pending)pending.cancelled=true
    return this.runs.stop(runId)
  }
  // A lost remote receipt may coincide with a local pause. Wake only the
  // exact owned child through its cancel gate. Never touch an external
  // renderer or wait here for a promise containing the current model turn.
  releaseUnknown(w,r){
    const ink=this.ink()
    this.scopes.delete(r.requestId)
    const jid=r.jobId||ink.writers?.get(w.documentId)
    const live=jid&&ink.children?.get(jid)
    if(!live)return
    const m=ink.records.get(live.j)
    check(!live.j.external&&live.j.mode==='live'&&m&&m.workId===w.workId&&m.documentId===w.documentId&&m.requestId===r.requestId&&
      m.artistId===r.artistId&&live.j.id===jid&&ink.writers.get(w.documentId)===jid,
      '无法核实本机作业归属，未操作其他任务。')
    if(!live.done&&live.pending!=='cancel'&&['paused','starting','running'].includes(live.j.status))live.action('cancel')
    return live
  }
  async drainUnknown(w,r){
    const live=this.releaseUnknown(w,r)
    if(!live)return
    const ink=this.ink()
    for(let n=0;n<100&&!this.closed&&ink.children.get(live.j.id)===live;n++)
      await new Promise(resolve=>setTimeout(resolve,50))
    check(!this.closed&&ink.children.get(live.j.id)!==live,'正在保存原稿并停止本机绘制，请稍后再核对。')
  }
  observe(job,recovering=false){
    if(this.closed||!job?.workId||!job.requestId||job.external||job.mode!=='live')return
    const {workId,requestId,documentRevision:rev}=job
    const signature=[job.status,rev,job.requestId].join('/')
    const last=this.observed.get(job.id)
    if(!recovering&&last&&(last.at>job.updatedAt||last.signature===signature))return
    const w=this.read(workId,true)
    const r=w&&request(w,requestId)
    if(!r||r.jobId&&job.id!==r.jobId||r.artistId!==job.artistId||r.feedbackVersion!==job.feedbackVersion||
      !active(r)&&r.status!=='paused'&&!(recovering&&r.status==='unknown'))return
    if(job.engine==='sunburst'?!making(r):!drawing(r)||w.documentId!==job.documentId)return
    this.observed.set(job.id,{signature,at:job.updatedAt})
    const status=({starting:'running',running:'running',paused:'paused',cancelled:'cancelled',failed:'failed',
      interrupted:'unknown',completed:'completed',revision:'cancelled'})[job.status]
    if(!status)return
    r.status=status;r.updatedAt=Date.now();r.jobId=job.id
    const owner=w.activeRequestId===requestId||!w.activeRequestId&&recovering
    if(owner){
      w.jobId=job.id
      if(active(r)||status==='paused')w.activeRequestId=requestId
      else delete w.activeRequestId
    }
    if(status==='unknown')r.error=job.error||UNKNOWN
    else if(status==='failed'||status==='cancelled')r.error=job.error||job.phase||'作业已停止。'
    else delete r.error
    if(making(r)){
      const link=this.images().link(job.id)
      if(link?.requestId!==requestId||link.revision!==r.revision||link.workId!==workId)return
      Object.assign(r,{prompt:link.prompt,size:link.size,quality:link.quality})
      if(status==='completed'){
        if(owner&&w.feedbackVersion===r.feedbackVersion&&w.revision===r.revision){
          try{
            this.images().original(job.id,w.workId)
            w.latestJobId=job.id;w.revision++;handled(w,r)
          }catch(e){r.status='unknown';r.error=e.message}
        }else{r.status='stale';r.error='新批注或画面已变化。旧成图已保留，未替换当前稿。'}
      }
    }else{
      if(owner&&Number.isSafeInteger(rev)&&rev>=w.revision&&r.feedbackVersion===w.feedbackVersion)w.revision=rev
      if(!active(r)&&status!=='paused')this.scopes.delete(requestId)
      if(status==='completed'&&r.feedbackVersion===w.feedbackVersion)handled(w,r)
    }
    if(!w.activeRequestId)w.activeRequestId=w.requests.findLast(x=>x.status==='paused')?.requestId
    return this.put(w)
  }
  async recover(w,rid,acknowledge){
    const r=request(w,rid)
    check(r?.status==='unknown','该请求无需核对。')
    check(!this.tasks.has(rid)&&![...this.executing.values()].some(t=>t.requestId===rid),'正在结束上次连接，请稍后核对。')
    if(drawing(r))await this.drainUnknown(w,r)
    const job=drawing(r)?this.ink().list().find(j=>j.workId===w.workId&&j.requestId===rid):making(r)?this.images().byRequest(rid):null
    if(job){
      if(drawing(r)&&job.status!=='completed'){
        check(!this.ink().children.has(job.id),'原作业仍未完全停止，请稍后刷新。')
      }else{
        this.observe(job,true)
        if(request(this.read(w.workId),rid).status!=='unknown')return this.read(w.workId)
      }
    }
    const lookup=this.db.prepare('SELECT thread,turn FROM art_request WHERE id=? AND work=?').get(rid,w.workId)
    const thread=this.session(w)
    if((!job||drawing(r))&&!acknowledge&&thread&&thread.id===lookup?.thread&&lookup.turn){
      let page
      try{
        const rpc=await this.catalog.connect()
        check(await accountKey(rpc)===thread.account,'请切回原账号核实画师回执。')
        page=await rpc.call('thread/turns/list',{threadId:thread.id,sortDirection:'desc',limit:8,itemsView:'full'})
      }catch{
        return this.update(w.workId,rid,(_,row)=>{
          if(row.status!=='unknown')return false
          row.error='未能查询原回合。请检查原账号和连接，或在核对远端结果后手动结束等待。'
        })
      }
      const turn=page.data?.find(t=>t.id===lookup.turn)
      if(turn?.status==='inProgress')throw Error('原回合仍在进行中，请稍后核对。')
      if(turn?.status==='completed'){
        const receipt=this.db.prepare('SELECT cursor FROM art_submission WHERE request=? AND thread=? AND turn=?').get(rid,thread.id,turn.id)
        if(receipt)this.db.prepare('UPDATE artist_thread SET cursor=? WHERE id=? AND retired=0').run(receipt.cursor,thread.id)
      }
      if(turn?.status==='completed'&&r.action==='talk'){
        const reply=(turn.items||[]).filter(i=>i.type==='agentMessage'&&i.text).map(i=>i.text).join('\n')
        if(reply)return this.update(w.workId,rid,(current,row)=>{
          if(row.status!=='unknown')return false
          row.status='completed';row.reply=reply;delete row.error;discussionDone(current,row)
        })
      }
      if(turn?.status==='failed'||turn?.status==='interrupted'||turn?.status==='completed'&&drawing(r))return this.update(w.workId,rid,(_,row)=>{
        if(row.status!=='unknown')return false
        row.status='failed';row.error=turn.status==='completed'?'远端回合已完成，本机绘制中断。已保留已落笔内容，未重发。':'原回合未完成，未自动重发。'
      })
    }
    return this.update(w.workId,rid,(_,row)=>{
      if(row.status!=='unknown')return false
      if(acknowledge){
        row.status='cancelled';row.error='已人工核对并结束本机等待，未重发。远端结果未知。'
      }else row.error='本机尚无确定结果。请先人工核对原作业及服务端额度，避免重复提交。'
    })
  }
  rebuild(w,rid,handover){
    const r=request(w,rid),session=this.session(w)
    const failed=this.db.prepare('SELECT thread FROM art_request WHERE id=? AND work=?').get(rid,w.workId)
    check(session&&r?.canRebuild&&r.artistId===w.artistId&&!w.activeRequestId&&!w.requests.some(t=>t.status==='unknown'),
      '未确认原线程不可恢复，禁止另外建立分支。')
    check(session.id===failed?.thread,'原画师对话已恢复或变更，不能使用旧回执重新建立。')
    prepareTransfer(w,handover)
    delete r.canRebuild
    r.error='原画师记录已保留。下一次发送将用当前有效要求建立独立对话。'
    this.db.exec('BEGIN IMMEDIATE')
    try{
      this.db.prepare('UPDATE artist_thread SET retired=1 WHERE id=?').run(session.id)
      this.put(w,false)
      this.db.exec('COMMIT')
    }catch(e){if(this.db.isTransaction)this.db.exec('ROLLBACK');throw e}
    this.emit(w)
    return w
  }
  async stop(w,rid){
    const row=request(w,rid),t=this.tasks.get(rid)
    if(row?.status==='unknown'&&drawing(row)){
      await this.drainUnknown(w,row)
      return this.read(w.workId)
    }
    check(active(row)||row?.status==='paused','作业已经结束。')
    if(t){t.cancelled=true;this.stopArtist(t.runId)}
    if(row.jobId){
      const job=drawing(row)?await this.ink().control(row.jobId,'cancel'):this.images().cancel(row.jobId)
      this.observe(job)
    }
    return this.read(w.workId)
  }
  session(w){
    return this.db.prepare('SELECT * FROM artist_thread WHERE work=? AND artist=? AND scope=? AND retired=0')
      .get(w.workId,w.artistId,scope)
  }
  // Both a spoken turn and a structured drawing batch use this same narrow
  // entry. A changed task schema belongs to one turn only.
  async runArtist(q,options={}){
    const {workId,artistId,runId,requestId}=q
    const running=this.tasks.get(requestId)||this.scopes.get(requestId)
    check(!this.closed&&running&&running.workId===workId,'本次作业已停止。')
    const item={workId,requestId,cancelled:false}
    const previous=[...this.executing.values()].findLast(v=>v.workId===workId)
    let release
    item.done=new Promise(resolve=>release=resolve)
    this.executing.set(runId,item)
    try{
      if(previous)await previous.done
      const checkNow=()=>{
        check(!this.closed&&!item.cancelled&&!running.cancelled,'本次画师请求已停止。')
        const w=this.read(workId),row=request(w,requestId)
        check(!w.requests.some(t=>t.status==='unknown'),'上一次提交的结果待确认，已暂停发送。')
        check(row&&(active(row)||drawing(row)&&row.status==='paused')&&row.artistId===artistId&&w.artistId===artistId&&
          row.feedbackVersion===w.feedbackVersion&&row.feedbackVersion===q.feedbackVersion,'人物或反馈已更新，本次未发出。')
        check(equal(running.profile,this.identity(w)),'人物卡已更改，请重新确认。')
        if(options.validate)options.validate()
        if(drawing(row))this.verified(w)
        return w
      }
      const w=checkNow()
      const session=this.session(w)
      const account=await accountKey(await this.catalog.connect())
      check(!session||session.account===account,'此作品的画师会话绑定了另一账号，请切回原账号。')
      const profile=running.profile
      const {model,effort}=await this.capability(profile,!!options.files?.length)
      check((!q.model||q.model===model)&&(!q.effort||q.effort===effort),'人物卡模型或思考强度已改变，请重新核对。')
      checkNow()
      let threadId=session?.id
      const before=JSON.parse(session?.cursor||'{}')
      const role=hash(JSON.stringify(profile.artist)),brief=hash(w.brief),target=hash(JSON.stringify(profile.avatar||null))
      const parts=[]
      if(role!==before.role)parts.push('当前画师身份与表现风格：'+JSON.stringify(profile.artist))
      if(target!==before.target&&(profile.avatar||before.target))parts.push(profile.avatar?'头像目标（独立于画师）：'+JSON.stringify(profile.avatar):'已取消头像目标。')
      if(brief!==before.brief&&(w.brief||before.brief))parts.push('当前有效创作约束，替换旧约束：'+(w.brief||'已清空'))
      if(w.transfer&&before.transfer!==w.transfer&&w.handover){
        const current=request(w,requestId).text
        const notes=w.handover.split('\n').filter(line=>line&&!w.brief.includes(line)&&!current.includes(line)).join('\n')
        if(notes)parts.push('用户已确认的本作交接要求。若内容冲突，优先遵循当前约束和最新意见。\n'+notes)
      }
      const refs=new Set(hints(w)),sent=new Set(before.refs||[])
      if(options.referenceDigest)sent.add(options.referenceDigest)
      const files=(options.files||[]).filter(f=>{
        const ref=w.references.find(t=>t.path===f.path)
        if(!ref)return true
        if(sent.has(ref.digest))return false
        sent.add(ref.digest);return true
      })
      if((before.refs||[]).some(v=>!refs.has(v)))parts.push('参考资料已重新选择，忽略被移除的旧参考，仅按当前要求执行。')
      if(files.length)parts.push('本轮图片依次为 '+files.map(f=>w.references.some(t=>t.path===f.path)?'用户参考':crop(f.name||'当前画面',64)).join('、')+'。')
      parts.push(q.instructions||'',options.textForFiles?options.textForFiles(files):q.text)
      const cursor=turnId=>JSON.stringify({turnId,role,brief,target,transfer:w.transfer,refs:[...sent].filter(v=>refs.has(v)),view:options.sourceId||before.view})
      this.db.prepare('UPDATE art_request SET thread=?,turn=NULL WHERE id=? AND work=?').run(threadId||null,requestId,workId)
      this.db.prepare('DELETE FROM art_submission WHERE request=?').run(requestId)
      const artistScope={account,register:t=>{
        check(!this.store.owns(t)&&!this.session(w),'已有画师线程，禁止覆盖。')
        this.db.prepare('INSERT INTO artist_thread(id,work,artist,account,scope) VALUES(?,?,?,?,?)').run(t,workId,artistId,account,scope)
        threadId=t
      },verify:()=>{
        const current=checkNow()
        check(this.session(current)?.id===threadId,'原画师会话已变化。')
        if(current.requests.some(r=>r.artistId===artistId&&r.canRebuild)){
          for(const r of current.requests)if(r.artistId===artistId)delete r.canRebuild
          this.put(current)
        }
      }}
      const result=await this.runs.run({runId,threadId,model,effort,instructions:policy,
        text:parts.filter(Boolean).join('\n\n'),allowWrite:false},{
        artistScope,files,trackUsage:true,outputSchema:options.outputSchema,
        onSubmitted:turnId=>{
          if(this.closed)return
          this.db.prepare('UPDATE art_request SET thread=?,turn=? WHERE id=? AND work=?').run(threadId,turnId,requestId,workId)
          this.db.prepare('INSERT OR REPLACE INTO art_submission VALUES(?,?,?,?)').run(requestId,threadId,turnId,cursor(turnId))
          options.onSubmitted?.(turnId,files)
        }
      })
      if(this.closed)return result
      if(item.rerouted||result.actualModel&&result.actualModel!==model||result.actualEffort&&effort&&result.actualEffort!==effort){
        result.status=result.unconfirmed?'interrupted':'failed'
        result.error='画师被切换至其他模型或实际配置与所选不符，已拒绝使用该回合。'
        this.update(workId,requestId,(_,r)=>{
          r.actualModel=result.actualModel;r.actualEffort=result.actualEffort;r.error=result.error
        })
      }
      if(result.status==='completed'&&threadId){
        this.db.prepare('UPDATE artist_thread SET cursor=? WHERE id=? AND retired=0').run(cursor(result.turnId),threadId)
      }else if(session&&!result.sent&&/thread.*(?:not found|does not exist|no rollout)|no rollout found|未找到.*会话/i.test(result.error||'')){
        running.canRebuild=true
        this.update(workId,requestId,(_,r)=>{r.canRebuild=true})
      }
      if(result.unconfirmed){
        running.unknown=true
        if(drawing(request(w,requestId))){
          const state=this.update(workId,requestId,(_,r)=>{r.status='unknown';r.error=UNKNOWN})
          try{this.releaseUnknown(state,request(state,requestId))}
          catch{ /* recover() retries the same checked local release. */ }
        }
      }
      if(!result.unconfirmed)this.db.prepare('DELETE FROM art_submission WHERE request=?').run(requestId)
      return result
    }finally{this.executing.delete(runId);release()}
  }
  async discuss(w,r,p,t){
    const key={workId:w.workId,artistId:r.artistId,artist:r.artist,requestId:r.requestId,revision:r.revision,feedbackVersion:r.feedbackVersion,markRevision:w.markRevision}
    const originals=()=>{
      this.guard(t)
      const source=r.baseJobId?this.images().original(r.baseJobId,w.workId):null
      const refs=this.verified(w)
      return source?[source,...refs.filter(f=>f.digest!==source.digest)]:refs
    }
    const files=originals()
    const cursor=this.session(w)?.cursor
    const shown=JSON.parse(cursor||'{}').view
    const show=!!(w.marks.length||p.includePicture||r.action==='edit'||!cursor||r.baseJobId&&r.baseJobId!==shown)
    const previousRefs=JSON.parse(cursor||'{}').refs||[]
    let input,referenceDigest
    try{
      if(show&&w.tool==='stroke'&&w.documentId){
        input=await this.ink().input({...key,documentId:w.documentId,marks:w.marks,region:p.region})
      }else if(show&&r.baseJobId){
        // The preview renderer accepts only confirmed files. Persist the
        // validated local link, never a copy of the pixels.
        this.store.remember(files[0].path)
        input=await this.ink().input({...key,sourceId:r.baseJobId,path:files[0].path,marks:w.marks})
      }else if(!r.baseJobId&&files.length){
        const fresh=files.find(f=>!previousRefs.includes(f.digest))||(p.includePicture?files[0]:null)
        if(fresh){
          referenceDigest=fresh.digest
          input=await this.ink().input({...key,sourceId:fresh.fileRef,path:fresh.path})
          for(const file of input.files)file.name='本次选定的参考图'
        }
      }else if(p.includePicture&&!files.length)throw Error('请先选择要附带的画面。')
      this.guard(t)
      const refs=files.slice(r.baseJobId?1:0)
      const submitted=[...(input?.files||[]),...refs]
      const model=await this.capability(t.profile,submitted.length>0)
      this.guard(t)
      this.update(w.workId,t.rid,(_,row)=>Object.assign(row,model))
      const instructions=making(r)?
        '本轮为出图准备。请在 reply 中用中文简述方案，prompt 返回可直接提交的完整英文画面提示词，限 6000 字。选择合适的 size 和 quality。头像固定 1024x1024。禁止写入身份资料、文件路径或任何工具指令。'+
        (r.baseJobId?'本次编辑原图。根据画师预览与圈画，精确描述要改的位置和保留部分。图像服务只收到干净原图作为第一张图，之后是选定参考，绝不能要求服务重现批注。':'本次生成新图。结合用户已选参考的风格与用途。'):
        '本轮只讨论创作思路和调整意见，以自然中文回答。不要绘制、输出笔迹或声称已经生成。'
      const out=await this.runArtist({...key,runId:t.runId,...model,instructions,text:r.text||'请根据当前创作要求与批注处理。'},{
        files:submitted,referenceDigest,sourceId:input?r.baseJobId:undefined,outputSchema:making(r)?imageSchema:undefined,validate:originals,
        onSubmitted:(turnId,sent)=>{input?.onSubmitted(turnId);this.submitted({...key,attached:sent.length>0})}
      })
      check(out.status==='completed',out.error||'未收到画师的完整回复。')
      input?.onReceipt(out)
      const meta={usage:out.usage,actualModel:out.actualModel,actualEffort:out.actualEffort}
      if(r.action==='talk'){
        check(out.text?.trim(),'画师没有返回文字，请核对本次回合。')
        return this.update(w.workId,t.rid,(next,row)=>{
          Object.assign(row,meta,{reply:out.text,status:'completed'})
          discussionDone(next,row)
        })
      }
      this.guard(t)
      let plan
      try{plan=JSON.parse(out.text)}catch{throw Error('画师未提供完整出图方案，本次未调用图像服务。')}
      check(plan&&str(plan.prompt,6000).trim()&&['1024x1024','1536x1024','1024x1536'].includes(plan.size)&&
        ['medium','high'].includes(plan.quality),'画师出图参数无效，未提交生成。')
      const size=w.avatarTargetId?'1024x1024':plan.size,quality=plan.quality
      this.update(w.workId,t.rid,(_,row)=>Object.assign(row,meta,{reply:str(plan.reply,6000)}))
      const job=await this.images().start({prompt:plan.prompt,name:w.name},{...key,files:()=>originals().map(f=>f.path),
        meta:{artistId:r.artistId,artist:r.artist,roomId:w.roomId,baseJobId:r.baseJobId,feedbackVersion:w.feedbackVersion,
          revision:w.revision,refs:hints(w),size,quality}})
      this.observe(job)
    }finally{input?.close()}
  }
  invoke(op,p={}){
    check(!this.closed,'画室正在关闭。')
    if(op==='list')return this.db.prepare('SELECT body FROM artwork').all().map(row=>summary(JSON.parse(row.body))).sort((a,b)=>b.updatedAt-a.updatedAt)
    if(op==='save')return this.save(p)
    const w=this.read(p.workId)
    switch(op){
      case 'open':return w
      case 'send':return this.send(w,p)
      case 'hold':return this.hold(w,p.marking===true)
      case 'stop':return this.stop(w,id(p.requestId))
      case 'recover':return this.recover(w,id(p.requestId),p.acknowledge===true)
      case 'rebuild':return this.rebuild(w,id(p.requestId),p.handover)
      case 'vision':return this.ink().vision(w.workId,p.id?id(p.id):undefined)
      case 'favorite':return this.ink().favorite(w.workId,id(p.id),p.keep===true)
      default:throw Error('未知的画室操作。')
    }
  }
}
module.exports={Art}
