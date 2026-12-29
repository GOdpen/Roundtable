'use strict'
const { randomUUID }=require('node:crypto')
const { digest,MAX_JSON }=require('./storage.cjs')
const { keys,modes,isObject,validId,string,num,check,choice,color,picture,avatar,card,settings,mergeLayouts,describe }=require('./migration-config.cjs')
const full=v=>string(v,Infinity)
const mode=v=>modes.includes(v)?v:'work'
const array=v=>Array.isArray(v)?v:[]
const groups=['people','rooms','history','tasks']
const time=v=>num(v,0,8640000000000000,0)
const status=v=>['completed','failed','interrupted','stopped'].includes(v)?v:'interrupted'
const hash=v=>digest(JSON.stringify(v,(_,item)=>isObject(item)?Object.fromEntries(Object.keys(item).sort().map(k=>[k,item[k]])):item))
const objId=(id)=>{check(validId(id),'记录编号无效。');return id}
function index(rows){
  const m=new Map()
  for(const row of rows){const id=objId(row?.id);check(!m.has(id),'来源中有重复编号。');m.set(id,row)}
  return m
}
function tables(value){
  check(value?.schema===1&&groups.every(k=>Array.isArray(value[k])),'需要圆桌 schema 1 完整资料。')
  const result=Object.fromEntries(groups.map(k=>[k,index(value[k])]))
  check(!result.people.has('me')&&!result.people.has('system'))
  for(const k of ['history','tasks'])for(const row of value[k])check(result.rooms.has(row.roomId),'来源含无所属会话的记录。')
  return result
}
function portableCard(p,doc){
  const read=v=>typeof v==='string'&&/^@rt-face:\d+$/.test(v)?doc.faceIndex?.[Number(v.slice(9))]:v
  const resolve=v=>({...v,avatar:read(v?.avatar),expressions:array(v?.expressions).map(e=>({...e,avatar:read(e?.avatar)}))})
  return card({...resolve(p),overrides:Object.fromEntries(modes.filter(k=>p.overrides?.[k]).map(k=>[k,resolve(p.overrides[k])]))})
}
function sourceOf(raw,origin,meta){
  const source={origin,...meta,rooms:[],people:[],history:[],tasks:[],config:{},warnings:[],files:new Map(),faces:[]}
  if(raw?.schema===1){
    tables(raw)
    source.format=meta.sqlite?'SQLite · schema 1':'JSON · schema 1'
    source.rooms=raw.rooms
    source.history=raw.history
    source.tasks=raw.tasks
    source.people=raw.people.map(v=>({id:v.id,...portableCard(v,raw)}))
    source.config=raw.defaults?settings(choice(raw.defaults)):{}
    source.faces=array(raw.faceIndex)
    source.files=index(array(raw.fileIndex))
    for(const r of source.rooms){
      check(typeof r.name==='string'&&typeof r.demo==='boolean'&&Array.isArray(r.members),'会话资料不完整。')
      const members=new Set()
      for(const m of r.members){check(validId(m?.personId)&&!members.has(m.personId),'成员关系无效或重复。');members.add(m.personId)}
    }
    for(const m of source.history){
      check(typeof m.text==='string'&&validId(m.personId)&&Array.isArray(m.versions)&&m.versions.every(v=>typeof v?.text==='string'),'消息或版本格式无效。')
      if(m.versions.length)check(Number.isInteger(m.version)&&m.version>=0&&m.version<m.versions.length,'选中的消息版本无效。')
    }
    source.warnings.push('旧库未携带本机界面设置，保留当前设置。画室工程、工作流和本机授权不迁移。')
  }else if(raw?.schema==='roundtable-config'&&raw.version===1){
    source.format='圆桌配置 JSON v1'
    source.config=settings(raw.config||{})
    check(!raw.people||Array.isArray(raw.people))
    source.people=array(raw.people).map((p,i)=>({id:validId(p.id)?p.id:'card-'+i,...card(p)}))
    index(source.people)
    check(source.people.length||Object.keys(source.config).length,'配置中没有可用项目。')
  }else if(raw?.schema==='roundtable-theme-1'){
    source.format='主题 JSON';source.config=settings({look:raw,theme:raw.preset,font:raw.size})
  }else if(raw?.version===1&&raw.zones){
    source.format='工作台布局 JSON';source.config=settings({layout:raw})
  }else{
    check(isObject(raw)&&!raw.schema,'不支持的格式。请提供完整圆桌备份、配置或人物卡。')
    source.format='人物卡 JSON'
    source.people=[{...card(raw),id:'card'}]
  }
  return source
}
function select(ids,m){
  check(Array.isArray(ids)&&ids.every(x=>typeof x==='string'&&m.has(x)),'选择范围已失效，请重新预览。')
  return new Set(ids)
}
function preview(source,token){
  const stats=new Map(source.rooms.map(r=>[r.id,{count:0}]))
  for(const m of source.history){
    const row=stats.get(m.roomId),date=time(m.createdAt)
    row.count++
    if(date){row.start=Math.min(row.start||date,date);row.end=Math.max(row.end||date,date)}
  }
  return {token,name:source.name,format:source.format,version:source.version||'未知',current:false,
    rooms:source.rooms.map(r=>({id:r.id,name:r.name,direct:r.direct===true,people:r.members.map(m=>m.personId),...stats.get(r.id)})),
    people:source.people.map(({id,name,role})=>({id,name,role})),config:describe(source.config),warnings:[...source.warnings]}
}
function schedule(s,member,quote){
  const selected=v=>[...new Set(array(v).map(id=>member.get(id)).filter(Boolean))]
  const read=quote(s.quoteId,s.quoteVersion)
  const mode=['mention','all','free','relay'].includes(s.mode)?s.mode:'mention',targets=selected(s.targets)
  return {mode,targets,mentionTargets:mode==='mention'?targets:selected(s.mentionTargets),relayTargets:mode==='relay'?targets:selected(s.relayTargets),
    once:[],discussion:['friends','debate'].includes(s.discussion)?s.discussion:'natural',limit:num(s.limit,1,6,4),
    draft:full(s.draft),temporary:choice(),temporaryByPerson:{},...read}
}
function rp(v){
  const s=v?.scene,p=v?.identity
  return {scene:{location:string(s?.location,120),time:string(s?.time,120),weather:string(s?.weather,120),details:string(s?.details,4000),
    image:picture(s?.image,4000000),opacity:typeof s?.opacity==='number'?Math.max(0,Math.min(.65,s.opacity)):.16,hidden:s?.hidden===true},
    identity:{name:string(p?.name,40),avatar:avatar(p?.avatar),address:string(p?.address,40),appearance:string(p?.appearance,500),background:string(p?.background,2000)},
    kind:['dialogue','narration','action','aside','continue'].includes(v?.kind)?v.kind:'dialogue',action:string(v?.action,500),emotion:string(v?.emotion,24)}
}
// Match the renderer's packed representation without constructing expanded
// JSON. A portrait can occur in thousands of messages and their revisions.
const faceDigests=new WeakMap()
function faceKey(doc,value){
  if(typeof value!=='string'||!value.startsWith('data:image/'))return value
  if(!faceDigests.has(doc))faceDigests.set(doc,new Map())
  const cache=faceDigests.get(doc)
  if(!cache.has(value))cache.set(value,'img-'+digest(value))
  return cache.get(value)
}
function compactSnapshot(doc){
  const files=new Map(array(doc.fileIndex).map(f=>[f.id,f]))
  const faces=array(doc.faceIndex),nextFaces=new Map(),nextFiles=new Map()
  function walk(x){
    if(!x||typeof x!=='object')return
    for(const [k,v] of Object.entries(x)){
      if((k==='avatar'||k==='face')&&typeof v==='string'){
        const face=/^@rt-face:\d+$/.test(v)?faces[Number(v.slice(9))]:v
        if(typeof face!=='string'||!face.startsWith('data:image/'))continue
        if(!nextFaces.has(face))nextFaces.set(face,nextFaces.size)
        x[k]='@rt-face:'+nextFaces.get(face)
      }else if((k==='attachments'||k==='files')&&Array.isArray(v)){
        x[k]=v.map(row=>{
          const f=typeof row==='string'?files.get(row):row
          check(f?.id,'附件索引不完整，请核对资料。')
          if(!nextFiles.has(f.id))nextFiles.set(f.id,f)
          return f.id
        })
      }else walk(v)
    }
  }
  for(const key of groups)for(const row of doc[key])walk(row)
  doc.fileIndex=[...nextFiles.values()]
  if(nextFaces.size)doc.faceIndex=[...nextFaces.keys()]
  else delete doc.faceIndex
}
// Compare logical objects across fileIndex/faceIndex compaction and UI reload.
const pools=new WeakMap()
function fingerprint(doc,row){
  if(!pools.has(doc))pools.set(doc,new Map(array(doc.fileIndex).map(f=>[f.id,f])))
  const pool=pools.get(doc)
  return hash(JSON.parse(JSON.stringify(row,(k,v)=>{
    if(k==='avatar'||k==='face')return faceKey(doc,typeof v==='string'&&/^@rt-face:\d+$/.test(v)?doc.faceIndex?.[Number(v.slice(9))]||'':v)
    if((k==='files'||k==='attachments')&&Array.isArray(v))return v.map(x=>typeof x==='string'?pool.get(x):x)
    return v
  })))
}
function merge(doc,src,selection,ledger,preferences,policy={}){
  const current=tables(doc),people=index(src.people),rooms=index(src.rooms),history=index(src.history)
  const roomIds=select(selection?.rooms,rooms),personIds=select(selection?.people,people)
  const config=select(selection?.config,new Set(Object.keys(src.config)))
  const warnings=new Set(src.warnings),collisions=new Set(),files=new Set()
  const maps=Object.fromEntries(groups.map(k=>[k,new Map()]))
  const added=[],known=new Map(),prior=new Set(),restoredMembers=new Map()
  let existing=0
  const targetNames=new Set(doc.people.map(p=>p.name))
  for(const item of ledger){
    if(!current[item.kind]?.has(item.id))continue
    known.set([item.kind,item.old,item.digest].join(':'),item.id)
    if(item.kind==='rooms'&&item.members)restoredMembers.set(item.id,new Map(JSON.parse(item.members)))
    prior.add(item.kind+':'+item.old)
  }
  const assign=(kind,id,content,label,isolated=false)=>{
    let sig=hash(content),key=[kind,id,sig].join(':')
    // Only an offline, independently verified lineage can supply trusted
    // mappings. IPC never accepts a policy or a proposed destination ID.
    let next=policy.trusted?.[kind]?.get(id)||known.get(key)
    if(next)check(current[kind].has(next),'关联的目标记录已变化。')
    while(isolated&&next){
      const p=current.people.get(next)
      if(!policy.restricted?.has(next)&&!p.workspace&&!p.initiative?.enabled&&!p.agentFileId&&
        !modes.some(m=>p.overrides?.[m]?.agentFileId))break
      warnings.add('已在本机设置授权、工作区或主动发言的旧卡不绑定新群，将使用独立只读人物。')
      sig=hash([sig,next])
      next=known.get([kind,id,sig].join(':'))
    }
    if(next){existing++}
    else{
      if(current[kind].has(id)||prior.has(kind+':'+id))collisions.add(label+'的原编号对应不同来源或版本，将另存一份。')
      next=randomUUID()
      added.push({kind,old:id,id:next,digest:sig})
    }
    maps[kind].set(id,next)
    return next
  }
  const face=v=>{
    if(typeof v==='string'&&/^@rt-face:\d+$/.test(v)){
      v=src.faces[Number(v.slice(9))]
      if(!v)warnings.add('部分历史头像缺失，保留历史署名。')
    }
    return avatar(v)
  }
  const attach=list=>{
    const linked=new Map()
    for(let f of array(list)){
      const entry=typeof f==='string'?src.files.get(f):f
      if(!entry)warnings.add('部分旧文件索引缺失，需重新选择原件。')
      const path=string(entry?.path||entry?.originalPath,32768)
      const name=string(entry?.name,1024)||'旧附件（待绑定）'
      const ref=path||entry?.id||entry?.fileRef||(typeof f==='string'?f:name)
      const id='import-'+digest(JSON.stringify([src.origin,ref]))
      files.add(id)
      linked.set(id,{id,name,originalPath:path,path:'',size:num(entry?.size,0,Number.MAX_SAFE_INTEGER,0),
        type:entry?.isDirectory?'directory':'file',isImage:false,isDirectory:entry?.isDirectory===true})
    }
    return [...linked.values()]
  }
  // Match rooms by original identity, independent of locally assigned card
  // IDs. A later grant on an existing card must not duplicate its old room.
  const memberships=new Map(),roomNames=new Set(doc.rooms.map(r=>r.name)),newMembers=new Set()
  const sourceSignatures=new Map()
  for(const r of src.rooms)if(roomIds.has(r.id)){
    const identity={name:r.name,direct:!!r.direct,demo:r.demo,members:r.members.map(m=>{
      if(!sourceSignatures.has(m.personId))sourceSignatures.set(m.personId,hash(people.get(m.personId)||null))
      return [m.personId,sourceSignatures.get(m.personId),m.nickname,m.role,choice(m)]
    })}
    const id=assign('rooms',r.id,identity,'会话「'+r.name+'」')
    if(!current.rooms.has(id)&&roomNames.has(r.name))collisions.add('会话「'+r.name+'」同名，将保留独立记录。')
    roomNames.add(r.name)
    for(const m of r.members){
      if(!people.has(m.personId)){warnings.add('缺少成员卡，保留原署名并跳过该成员的绑定。');continue}
      const mapped=restoredMembers.get(id)?.get(m.personId)
      if(mapped&&!current.rooms.get(id).members.some(member=>member.personId===mapped))continue
      personIds.add(m.personId)
      if(!current.rooms.has(id))newMembers.add(m.personId)
    }
  }
  for(const p of src.people)if(personIds.has(p.id)){
    const {id:old,...fields}=p
    const id=assign('people',old,fields,'人物「'+p.name+'」',newMembers.has(old))
    if(current.people.has(id))continue
    if(targetNames.has(p.name))collisions.add('人物「'+p.name+'」同名，将保留两张独立卡。')
    targetNames.add(p.name)
    doc.people.push({id,...fields,workspace:''})
  }
  const addedRooms=new Map(added.filter(x=>x.kind==='rooms').map(x=>[x.id,x]))
  for(const r of src.rooms)if(roomIds.has(r.id)){
    const id=maps.rooms.get(r.id),local=current.rooms.get(id)
    const members=new Map(restoredMembers.get(id)||r.members.filter(m=>maps.people.has(m.personId)).map(m=>[m.personId,maps.people.get(m.personId)]))
    if(local){
      for(const [old,person] of members)if(!local.members.some(m=>m.personId===person))members.delete(old)
    }else addedRooms.get(id).members=JSON.stringify([...members])
    memberships.set(r.id,members)
  }
  const orphan=(old)=>'former-'+digest(JSON.stringify([src.origin,old]))
  const authorId=m=>['me','system'].includes(m.personId)?m.personId:memberships.get(m.roomId)?.get(m.personId)||orphan(m.personId)
  // The first import's author mapping identifies the historical source row.
  // It must not grant current membership to subsequent messages after removal.
  const signatureAuthor=m=>restoredMembers.get(maps.rooms.get(m.roomId))?.get(m.personId)||authorId(m)
  const selectedMessages=src.history.filter(m=>roomIds.has(m.roomId))
  const selectedTasks=src.tasks.filter(t=>roomIds.has(t.roomId))
  const messageFiles=new Map()
  for(const m of selectedMessages){
    const refs=attach(m.attachments)
    messageFiles.set(m.id,refs)
    const {attachments,...rest}=m
    assign('history',m.id,{...rest,roomId:maps.rooms.get(m.roomId),personId:signatureAuthor(m),attachments:refs,face:faceKey(src,face(m.face)),
      versions:m.versions.map(v=>({...v,face:faceKey(src,face(v.face))}))},'「'+rooms.get(m.roomId).name+'」的消息')
  }
  const getMessage=(room,id)=>history.get(id)?.roomId===room?maps.history.get(id)||'':''
  for(const t of selectedTasks){
    const {approval,files,threadId,cwd,sourceBranch,context,...other}=t
    assign('tasks',t.id,{...other,personId:signatureAuthor(t),roomId:maps.rooms.get(t.roomId),messageId:getMessage(t.roomId,t.messageId)},'历史任务')
  }
  const task=id=>maps.tasks.get(id)||''
  const quote=(room,id,v)=>{
    const quoteId=getMessage(room,id)
    if(!quoteId){if(id)warnings.add('部分引用找不到原消息，未跨会话绑定。');return {quoteId:''}}
    const original=history.get(id)
    if(v!==undefined&&!(Number.isInteger(v)&&v>=0&&(original.versions[v]||!v&&!original.versions.length))){
      warnings.add('部分引用版本缺失，已解除无效引用。')
      return {quoteId:''}
    }
    return {quoteId,quoteVersion:v}
  }
  for(const r of src.rooms)if(roomIds.has(r.id)){
    const id=maps.rooms.get(r.id)
    if(current.rooms.has(id))continue
    const members=memberships.get(r.id),interaction=mode(r.interaction)
    const sched=v=>schedule(v,members,(q,v)=>quote(r.id,q,v))
    const role=rp(r.rp)
    role.identity.avatar=face(r.rp?.identity?.avatar)
    doc.rooms.push({id,name:r.name,description:full(r.description),direct:r.direct===true,demo:r.demo,archived:false,pinned:false,
      interaction,...sched(r),rp:role,idleMinutes:num(r.idleMinutes,1,180,15),widths:{},
      schedules:Object.fromEntries(modes.filter(k=>k!==interaction&&isObject(r.schedules?.[k])).map(k=>[k,sched(r.schedules[k])])),
      members:r.members.filter(m=>members.has(m.personId)).map(m=>({
        personId:members.get(m.personId),nickname:full(m.nickname),role:full(m.role),...choice(m),cwd:'',sourceThreadId:'',threadId:'',
        readAt:time(m.readAt),readMessageId:getMessage(r.id,m.readMessageId),speaking:['mention','priority'].includes(m.speaking)?m.speaking:'normal'
      })),attachments:attach(r.attachments),unread:0,updatedAt:time(r.updatedAt),workspace:'',workflows:[],paused:false,writes:{}})
  }
  const pending=new Map()
  for(const m of selectedMessages){
    const id=maps.history.get(m.id)
    if(current.history.has(id))continue
    const local=rooms.get(m.roomId).members.find(p=>p.personId===m.personId)
    const fallback=m.personId==='me'?'我':m.personId==='system'?'系统':local?.nickname||people.get(m.personId)?.name||'原成员'
    const version=v=>({text:v.text,author:full(v.author)||full(m.author)||fallback,face:face(v.face)||face(m.face),role:full(v.role),
      color:color(v.color)||undefined,emotion:full(v.emotion),action:full(v.action),interaction:mode(v.interaction||m.interaction),
      kind:['dialogue','narration','action','aside','continue'].includes(v.kind)?v.kind:undefined,
      runId:task(v.runId),status:status(v.status),createdAt:time(v.createdAt),...choice(v)})
    pending.set(id,{...version(m),id,roomId:maps.rooms.get(m.roomId),personId:authorId(m),attachments:messageFiles.get(m.id),
      versions:m.versions.map(version),version:m.version||0,...quote(m.roomId,m.quoteId,m.quoteVersion)})
  }
  // Restore holes before their next retained source row. Remaining additions
  // precede newer local messages without reordering any existing pair.
  if(pending.size){
    const successor=new Map(),lastRetained=new Map(),before=new Map(),tails=new Map()
    for(let n=selectedMessages.length-1;n>=0;n--){
      const m=selectedMessages[n],id=maps.history.get(m.id),row=pending.get(id)
      if(!row){
        successor.set(m.roomId,id)
        const destination=maps.rooms.get(m.roomId)
        if(!lastRetained.has(destination))lastRetained.set(destination,id)
        continue
      }
      const anchor=successor.get(m.roomId),list=anchor?before:tails,key=anchor||row.roomId
      if(!list.has(key))list.set(key,[])
      list.get(key).push(row)
    }
    const result=[]
    for(const row of doc.history){
      const head=before.get(row.id),tail=tails.get(row.roomId)
      while(head?.length)result.push(head.pop())
      while(tail?.length&&!lastRetained.has(row.roomId)&&tail.at(-1).createdAt<row.createdAt)result.push(tail.pop())
      result.push(row)
      if(lastRetained.get(row.roomId)===row.id)lastRetained.delete(row.roomId)
    }
    for(const row of pending.values())if(tails.get(row.roomId)?.at(-1)===row){result.push(row);tails.get(row.roomId).pop()}
    doc.history=result
  }
  for(const t of selectedTasks){
    const id=task(t.id)
    if(current.tasks.has(id))continue
    const link=key=>getMessage(t.roomId,t[key])
    doc.tasks.push({id,roomId:maps.rooms.get(t.roomId),personId:authorId(t),historical:true,interaction:mode(t.interaction),
      status:status(t.status),progress:'导入的历史记录',error:'',allowWrite:false,startedAt:time(t.startedAt),endedAt:time(t.endedAt),
      prompt:'',...choice(t),messageId:link('messageId'),requestMessageId:link('requestMessageId'),visibleThroughId:link('visibleThroughId'),
      unreadFromId:link('unreadFromId'),retryOfRunId:task(t.retryOfRunId),sent:false,files:attach(t.files)})
  }
  const next=structuredClone(preferences),changes={}
  for(const k of config){
    const value=k==='layout'?mergeLayouts(preferences.layout,src.config.layout):src.config[k]
    if(hash(value)===hash(preferences[k]??null))continue
    changes[k]={before:preferences[k],after:value}
    next[k]=value
    if(k==='model'||k==='effort')doc.defaults[k]=value
  }
  if(files.size)warnings.add('附件仅保留线索，重新绑定前不可读取或发送。')
  if(selectedTasks.length)warnings.add('旧任务仅作历史展示，不恢复审批、授权或原线程。')
  const counts={rooms:doc.rooms.length-current.rooms.size,people:doc.people.length-current.people.size,messages:doc.history.length-current.history.size,tasks:doc.tasks.length-current.tasks.size}
  const summary={...counts,files:files.size,existing,config:Object.keys(changes),conflicts:[...collisions],warnings:[...warnings]}
  const result={...counts,roomId:maps.rooms.values().next().value,personId:maps.people.values().next().value,skipped:existing,warnings:[...warnings]}
  return {added,changes,next,result,summary}
}
module.exports={hash,tables,sourceOf,preview,merge,fingerprint,groups,portableCard,compactSnapshot}
