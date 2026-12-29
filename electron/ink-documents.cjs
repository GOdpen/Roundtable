'use strict'
const fs=require('node:fs'),path=require('node:path')
const {randomUUID,createHash}=require('node:crypto')
const {dialog}=require('electron')
const reg=require('../ink/live/registry.cjs')
const limits=require('../ink/engine/stroke-limits.js')
const force=require('../ink/engine/force.js')
const {Sheet}=require('./ink-canvas.cjs')
const {canonical,destination}=require('./ink-paths.cjs')
const types=['dragon','oil','watercolor','ink','pastel','charcoal','hatching','pointillism','woodcut']
const ext={'.png':'png','.jpg':'jpeg','.jpeg':'jpeg','.webp':'webp'}
const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
const title=(x,n=80)=>String(x||'').trim().replace(/[\x00-\x1f\\/:?"<>|*]/g,' ').slice(0,n)||'未命名'
const range=(n,a,b,int=false)=>Number.isFinite(n)&&n>=a&&n<=b&&(!int||Number.isInteger(n))
function check(ok,msg){if(!ok)throw Error(msg)}
function save(file,data){
 const temp=file+'.'+randomUUID()
 fs.writeFileSync(temp,data,{flag:'wx',mode:0o600})
 fs.renameSync(temp,file)
}
function read(file){
 const stat=fs.lstatSync(file)
 check(stat.isFile()&&stat.size<=384*1024*1024,'文件须为不超过 384 MB 的普通文件')
 return JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''))
}
function region(r){
 if(!r)return
 return reg.revision({note:'范围',region:r}).region
}
function settings(v={}){
 const limits={load:[0,1],flex:[0,1],grain:[0,2],relief:[0,2],water:[0,1],spacing:[.5,2]}
 const result={}
 for(const [key,n] of Object.entries(v)){
  check(Object.hasOwn(limits,key)&&range(n,...limits[key]),'画材参数越界 '+key)
  result[key]=n
 }
 return result
}
function layer(name='画稿',medium='dragon',src={}){
 check(types.includes(medium),'未知画材')
 check(src.opacity==null||range(src.opacity,0,1),'图层不透明度应为 0–1')
 const id=src.id||randomUUID()
 check(typeof id==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(id),'图层编号异常')
 return {id,name:title(name),medium,settings:settings(src.settings),opacity:src.opacity??1,visible:src.visible!==false,locked:!!src.locked}
}
function stroke(s,w,h,legacy=false){
 check(s&&Array.isArray(s.points)&&range(s.points.length,1,legacy?500000:8192,true),'单笔需有 1–8192 个点')
 const margin=legacy?Math.max(w,h)*2:0
 check(s.points.every(p=>Array.isArray(p)&&p.length===2&&range(p[0],-margin,w+margin)&&range(p[1],-margin,h+margin)),'坐标不在画布内')
 const kind=s.kind??'pen',opacity=s.opacity??1
 check(['pen','line','eraser','marker','text'].includes(kind),'不支持的笔类')
 check(typeof s.color==='string'&&/^#[\da-f]{6}$/i.test(s.color),'笔色须为 #RRGGBB')
 check(range(s.width,legacy?.001:.1,legacy?16384:512)&&range(opacity,0,1),'笔宽或不透明度超限')
 check(!(s.pressure!=null&&s.pressureCurve!=null),'逐点压力与压力曲线只能选一项')
 const result={points:s.points,color:s.color,width:s.width,opacity,kind}
 if(s.pressure!=null){
  check(Array.isArray(s.pressure)&&s.pressure.length===s.points.length&&s.pressure.every(p=>range(p,0,1)),'压力必须与点数一致，范围 0–1')
  result.pressure=s.pressure
 }
 if(s.pressureCurve!=null){
  check(s.pressureCurve.length<=128,'压力曲线最多 128 个点')
  result.pressureCurve=force.validatePressureCurve(s.pressureCurve)
 }
 if(legacy){
  if(s.clip)result.clip=region(s.clip)
  for(const k of ['load','water','pressureGain','attack','release'])if(s[k]!=null){
   check(range(s[k],0,['water','load'].includes(k)?1:2),'旧稿运笔参数无效');result[k]=s[k]
  }
  for(const k of ['motion','ending','pathMode'])if(typeof s[k]==='string')result[k]=s[k].slice(0,32)
  if(s.times!=null){
   check(Array.isArray(s.times)&&s.times.length===s.points.length&&s.times.every(Number.isFinite),'时间数据无效')
   result.times=s.times
  }
  if(s.rinse)result.rinse=true
 }
 return result
}
function paperColor(v='#ffffff'){
 check(typeof v==='string'&&/^#[\da-f]{6}$/i.test(v),'纸色须为 #RRGGBB')
 return v.toLowerCase()
}
function create(name,width=1000,height=1000){
 check(range(width,64,4096,true)&&range(height,64,4096,true)&&width*height<=12000000,'画布单边 64–4096，最多 1200 万像素')
 return {format:'RTInk-3',id:randomUUID(),revision:1,name:title(name),width,height,paperColor:'#ffffff',updatedAt:Date.now(),layers:[layer()],references:[],strokes:[]}
}
function layered(name,width,height){
 const d=create(name,width,height)
 d.layers=['背景','主体','细节'].map(n=>layer(n))
 return d
}
function fromData(src){
 const legacy=src.format!=='RTInk-3'
 const width=legacy?src.w:src.width,height=legacy?src.h:src.height
 limits.dimensions(width,height)
 const d=create(src.name,1000,1000)
 d.width=width;d.height=height
 if(['dots','grid','lines'].includes(src.paper))d.paper=src.paper
 if(!legacy){
  d.paperColor=paperColor(src.paperColor)
  check(Array.isArray(src.layers)&&range(src.layers.length,1,16),'需要 1–16 个图层')
  d.layers=src.layers.map(v=>layer(v.name,v.medium,v))
  check(new Set(d.layers.map(l=>l.id)).size===d.layers.length,'图层编号重复')
 }else check(!src.paper||['plain','grid','dots','lines'].includes(src.paper),'未知画纸类型')
 check(Array.isArray(src.strokes),'没有可用轨迹')
 limits.check(src.strokes.length)
 const ids=new Set(d.layers.map(l=>l.id))
 d.strokes=src.strokes.map(s=>{
  const layerId=legacy?d.layers[0].id:s.layerId
  check(ids.has(layerId),'笔迹图层不存在')
  return {...stroke(s,width,height,true),layerId}
 })
 return d
}
function linked(d){return [...new Set([d.background,...d.references].filter(Boolean))]}
function available(store,file){
 const f=store.verify(file)
 check(f.isImage&&Object.hasOwn(ext,path.extname(f.path).toLowerCase()),'仅允许已授权的 PNG/JPEG/WebP 图片')
 const stat=fs.statSync(f.path)
 check(stat.size<=120*1024*1024,'单幅图片超过 120 MB')
 return f.path
}
function dataImage(store,file){
 const src=available(store,file)
 return 'data:image/'+ext[path.extname(src).toLowerCase()]+';base64,'+fs.readFileSync(src).toString('base64')
}
const asBytes=url=>Buffer.from(url.slice(url.indexOf(',')+1),'base64')
class Documents {
 constructor(host){
  this.host=host;this.store=host.store
  this.root=path.join(canonical(path.dirname(this.store.workspace)),'paintings')
  this.assets=path.join(this.root,'assets')
  this.outputs=path.join(this.root,'outputs')
  for(const dir of [this.root,this.assets,this.outputs]){fs.mkdirSync(dir,{recursive:true,mode:0o700});canonical(dir)}
  this.sheet=new Sheet();this.histories=new Map()
 }
 close(){this.sheet.close()}
 path(id){check(reg.valid(id),'作品编号无效');return path.join(this.root,id+'.json')}
 get(id,revision){
  const d=read(this.path(id))
  check(d.format==='RTInk-3'&&d.id===id,'作品损坏或格式不兼容')
  if(revision!==undefined)check(d.revision===revision,'画面版本已改变，请重新打开当前稿')
  return d
 }
 snapshot(d){
  const {id,revision,width,height,name,background,references,parentId,updatedAt}=d
  const missing=linked(d).filter(x=>{try{available(this.store,x);return false}catch{return true}})
  return {id,revision,name,width,height,paperColor:d.paperColor,updatedAt,background,references,parentId,count:d.strokes.length,missing}
 }
 list(){
  return fs.readdirSync(this.root).filter(f=>f.endsWith('.json')&&reg.valid(f.slice(0,-5))).map(f=>this.snapshot(this.get(f.slice(0,-5)))).sort((a,b)=>b.updatedAt-a.updatedAt)
 }
 persist(d,old){
  const file=this.path(d.id)
  limits.check(d.strokes.length)
  if(old)this.get(old.id,old.revision)
  else check(!fs.existsSync(file),'已有同名作品，拒绝覆盖')
  d.updatedAt=Date.now()
  save(file,JSON.stringify(d))
  return d
 }
 fork(old,count=old.strokes.length){
  check(range(count,0,old.strokes.length,true),'分版位置越界')
  return {...old,id:randomUUID(),parentId:old.id,revision:1,strokes:old.strokes.slice(0,count),updatedAt:Date.now()}
 }
 async render(d,{only,max=1500,region:r,partial=false}={}){
  const groups=new Map(d.layers.map(l=>[l.id,[]]))
  for(const s of d.strokes)groups.get(s.layerId).push(s)
  const layers=d.layers.map(l=>{
   const strokes=groups.get(l.id)
   return {...l,strokes,tag:hash(JSON.stringify([l.medium,l.settings,strokes]))}
  })
  let base
  if(d.background&&!only){
   try{base=dataImage(this.store,d.background)}catch(e){if(!partial)throw e}
  }
  return this.sheet.call('compose',{w:d.width,h:d.height,layers,base,paper:d.paper,paperColor:d.paperColor,only,max,region:r})
 }
 async view(d,rendered){
  const info=this.snapshot(d),h=this.histories.get(d.id)
  const counts=new Map()
  for(const s of d.strokes)counts.set(s.layerId,(counts.get(s.layerId)||0)+1)
  const {url}=rendered||await this.render(d,{partial:true})
  const wet=d.layers.some(x=>['ink','watercolor'].includes(x.medium))
  return {...info,url,layers:d.layers.map(l=>({...l,count:counts.get(l.id)||0})),canUndo:!!h?.undo.length,canRedo:!!h?.redo.length,
   notice:info.missing.length?'部分原件失效，画面可能不完整。请重新定位。':wet?'湿画按保存的笔路重算，未保存中间含水状态。':undefined}
 }
 async edit(p){
  const old=this.get(p.id,p.revision)
  const h=this.histories.get(p.id)||{undo:[],redo:[]}
  const d={...old,revision:old.revision+1,layers:old.layers.slice()}
  const i=d.layers.findIndex(l=>l.id===p.layerId),l=d.layers[i]
  const undo=p.action==='undo',redo=p.action==='redo'
  if(undo||redo){
   const src=undo?h.undo:h.redo
   check(src.length,'无可恢复的编辑')
   Object.assign(d,src.at(-1),{revision:old.revision+1})
  }else if(p.action==='add'){
   check(d.layers.length<16,'已达到 16 层上限')
   d.layers.push(layer(p.name,p.medium))
  }else if(p.action==='rename')d.name=title(p.name)
  else if(p.action==='paperColor')d.paperColor=paperColor(p.paperColor)
  else if(p.action==='references'){
   check(Array.isArray(p.paths)&&p.paths.length<=24,'最多关联 24 份参考')
   d.references=[...new Set(p.paths.map(x=>available(this.store,x)))]
  }else if(p.action==='relink'){
   const next=available(this.store,p.path)
   check(linked(d).includes(p.old),'待替换的引用已改变')
   if(d.background===p.old)d.background=next
   d.references=d.references.map(x=>x===p.old?next:x)
  }else{
   check(l,'请选择有效图层')
   if(l.locked)check(p.action==='update'&&Object.keys(p.patch).every(k=>['locked','visible'].includes(k)),'请先解锁目标图层')
   if(p.action==='update'){
    check(Object.keys(p.patch).every(k=>['name','medium','settings','visible','opacity','locked'].includes(k)),'不可修改图层编号')
    const q={...l,...p.patch}
    d.layers[i]=layer(q.name,q.medium,q)
   }else if(p.action==='remove'){
    check(d.layers.length>1,'至少保留一个图层')
    d.layers.splice(i,1)
    d.strokes=d.strokes.filter(s=>s.layerId!==l.id)
   }else if(p.action==='move'){
    check(range(p.index,0,d.layers.length-1,true),'排序位置无效')
    d.layers.splice(i,1);d.layers.splice(p.index,0,l)
   }else if(p.action==='pressure'){
    const index=d.strokes.map((s,k)=>s.layerId===l.id?k:-1).filter(n=>n!==-1)[p.index]
    check(typeof index==='number','未找到该笔迹')
    d.strokes=d.strokes.slice()
    d.strokes[index]={...stroke({...d.strokes[index],pressure:p.pressure,pressureCurve:p.pressureCurve},d.width,d.height,true),layerId:l.id}
   }else throw Error('未知编辑动作')
  }
  limits.check(d.strokes.length)
  const rendered=await this.render(d,{partial:true})
  if(p.preview)return {...await this.view(d,rendered),revision:old.revision}
  this.persist(d,old)
  if(undo){h.undo.pop();h.redo.push(old)}
  else {if(redo)h.redo.pop();else h.redo=[];h.undo.push(old)}
  const max=Math.min(24,Math.max(1,Math.floor(150000/Math.max(1,old.strokes.length))))
  if(h.undo.length>max)h.undo.splice(0,h.undo.length-max)
  this.histories.set(p.id,h)
  if(this.histories.size>12)this.histories.delete(this.histories.keys().next().value)
  return this.view(d,rendered)
 }
 asset(bytes,suffix){
  check(['.png','.jpg','.jpeg','.webp'].includes(suffix),'图片类型无效')
  const file=path.join(this.assets,hash(bytes)+suffix)
  if(!fs.existsSync(file))fs.writeFileSync(file,bytes,{flag:'wx'})
  else check(hash(fs.readFileSync(file))===hash(bytes),'内部图片原件已变化')
  return this.store.remember(file).path
 }
 async import(p){
  const job=p.jobId&&reg.job(p.jobId)
  const receipt=job&&this.host.records.get(job)
  if(receipt?.documentId){
   const current=this.get(receipt.documentId)
   if(!receipt.documentRevision||current.revision===receipt.documentRevision)return this.view(current)
   const snapshot=read(path.join(reg.folder(job.id),'手稿.json'))
   check(hash(JSON.stringify(snapshot))===receipt.digest,'旧版快照不可验证，仍可查看已导出成图')
   const next=this.fork(snapshot)
   const rendered=await this.render(next)
   return this.view(this.persist(next),rendered)
  }
  if(job?.mode==='replay'&&job.parentId){
   const source=reg.job(job.parentId)
   check(this.host.authorized(source)&&source.status!=='revision','外部作品需先获参与授权；改稿须交回原画师')
  }
  if(job)check(this.host.authorized(job)&&job.status!=='revision','外部改稿请交回原画师')
  const file=job?job.project:this.store.verify(p.path).path
  check(typeof file==='string','找不到笔迹工程')
  if(Object.hasOwn(ext,path.extname(file).toLowerCase())){
   const a=available(this.store,file)
   const {nativeImage}=require('electron')
   const {width,height}=nativeImage.createFromPath(a).getSize()
   limits.dimensions(width,height)
   const d=layered(path.parse(a).name)
   Object.assign(d,{width,height,background:a})
   return this.view(this.persist(d))
  }
  check(/\.json$/i.test(file),'请选择龙墨或圆桌 JSON 工程')
  const src=read(file),d=fromData(src)
  if(src.src){
   const m=/^data:image\/(png|jpeg|webp);base64,/i.exec(src.src)
   check(m,'旧稿仅允许内嵌底图')
   d.background=this.asset(asBytes(src.src),'.'+m[1].toLowerCase())
  }else if(src.format==='RTInk-3'){
   if(src.background)d.background=available(this.store,src.background)
   d.references=(src.references||[]).map(x=>available(this.store,x))
  }
  const rendered=await this.render(d)
  return this.view(this.persist(d),rendered)
 }
 async output(d,p){
  const json=p.format==='json'
  const ext=json?'json':'png'
  const pick=await dialog.showSaveDialog(this.host.owner(),{title:'导出当前版本',defaultPath:title(d.name)+'-v'+d.revision+'.'+ext,filters:[{name:ext.toUpperCase(),extensions:[ext]}],properties:['showOverwriteConfirmation']})
  if(pick.canceled||!pick.filePath)return false
  pick.filePath=destination(pick.filePath)
  check(pick.filePath.toLowerCase().endsWith('.'+ext),'导出文件格式不匹配')
  check(!linked(d).some(x=>x.toLowerCase()===pick.filePath.toLowerCase())&&!pick.filePath.toLowerCase().startsWith(this.root.toLowerCase()+path.sep),'不能覆盖工程或素材')
  const data=json?JSON.stringify(d):asBytes((await this.render(d,{max:0})).url)
  this.get(d.id,d.revision)
  save(pick.filePath,data)
  return true
 }
 async invoke(op,p={}){
  if(op==='list')return this.list()
  if(op==='create'){
   const d=layered(p.name,p.width,p.height)
   d.paperColor=paperColor(p.paperColor)
   if(p.background)d.background=available(this.store,p.background)
   if(p.references){check(Array.isArray(p.references)&&p.references.length<=24,'参考数量超限');d.references=[...new Set(p.references.map(x=>available(this.store,x)))]}
   return this.view(this.persist(d))
  }
  if(op==='import')return this.import(p)
  if(op==='sample'){
   const d=create('试笔',p.width,p.height)
   d.layers[0]=layer('笔刷',p.medium,{settings:p.settings})
   d.strokes=[{...stroke(p.stroke,d.width,d.height),layerId:d.layers[0].id}]
   return (await this.render(d,{max:0})).url
  }
  if(op==='open')return this.view(this.get(p.id))
  check(Number.isInteger(p.revision),'缺少当前作品版本')
  if(op==='edit')return this.edit(p)
  const d=this.get(p.id,p.revision)
  if(op==='fork')return this.view(this.persist(this.fork(d,p.count)))
  if(op==='strokeInfo'){
   const s=d.strokes.filter(s=>s.layerId===p.layerId)[p.index]
   check(!!s,'笔迹不存在');return s
  }
  if(op==='replay')return (await this.render(this.fork(d,p.count))).url
  if(op==='layer'){check(d.layers.some(l=>l.id===p.layerId),'找不到图层');return (await this.render(d,{only:p.layerId,max:0})).url}
  if(op==='export')return this.output(d,p)
  if(op==='attachment'){
   const bytes=asBytes((await this.render(d,{max:0})).url)
   this.get(d.id,d.revision)
   const folder=canonical(this.outputs)
   // An older draft may still point at this path. Never refresh a picked
   // file's fingerprint or overwrite it, even if only metadata has changed.
   for(let i=0;i<100;i++){
    const file=path.join(folder,d.id+'-'+d.revision+(i?'-'+i:'')+'.png')
    try{
     fs.writeFileSync(file,bytes,{flag:'wx',mode:0o600})
    }catch(e){
     if(e.code!=='EEXIST')throw e
     let old
     try{old=this.store.verify(file)}catch{continue}
     if(!old.isImage||fs.lstatSync(file).size!==bytes.length||!fs.readFileSync(file).equals(bytes))continue
     return {...old,size:bytes.length,fileRef:hash(old.path.toLowerCase())}
    }
    return this.store.remember(file)
   }
   throw Error('此版本已有过多被替换的图片，未引用外部修改稿')
  }
  throw Error('不支持的画室操作')
 }
}
module.exports={Documents,create,layered,fromData,linked,available,dataImage,title,settings,region,check,range,types,stroke,read,save,hash,asBytes}
