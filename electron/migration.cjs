'use strict'
const fs=require('node:fs')
const path=require('node:path')
const {DatabaseSync,backup}=require('node:sqlite')
const {randomUUID}=require('node:crypto')
const {digest,localPath,MAX_JSON,IMAGE_PREFIX,recoveryPoint}=require('./storage.cjs')
const {check,validId,settings,keys,choice}=require('./migration-config.cjs')
const {hash,tables,sourceOf,preview,merge,fingerprint,groups,portableCard,compactSnapshot}=require('./migration-data.cjs')

const fileKey=p=>path.resolve(p).toLowerCase()
const canonical=(file,dir=false)=>{
  check(localPath(file),'只可选择本机资料。')
  const resolved=fs.realpathSync.native(file)
  const stat=fs.lstatSync(file)
  check(localPath(resolved)&&!stat.isSymbolicLink()&&
    (dir?stat.isDirectory():stat.isFile()),'请选择本机原件，不能使用链接。')
  if(fileKey(file)!==fileKey(resolved)){
    // Windows sometimes gives the picker 8.3 directory names (notably TEMP).
    // Permit aliases only for the very same file and without any junction.
    check(same(file,resolved),'无法确认原件位置，请直接选择本机文件。')
    for(let part=path.dirname(file);path.dirname(part)!==part;part=path.dirname(part))
      check(!fs.lstatSync(part).isSymbolicLink(),'资料目录不能使用链接或目录联接。')
  }
  return resolved
}
function same(a,b){
  if(fileKey(a)===fileKey(b))return true
  const x=fs.statSync(a,{bigint:true}),y=fs.statSync(b,{bigint:true})
  return x.ino!==0n&&x.ino===y.ino&&x.dev===y.dev
}
const safeName=name=>name.replace(/[\0-\x1f\u202a-\u202e\u2066-\u2069]/g,'').slice(0,100)
const normalTable=(db,name)=>db.prepare("SELECT 1 FROM sqlite_schema WHERE name=? AND type='table' AND sql LIKE 'CREATE TABLE %'").get(name)
const maxReason='资料超过 256 MiB，未写入。请拆分后再导入。'
const unchanged='当前资料在预览后有变化，请重新打开来源核对。'
function decode(db){
  db.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON')
  check(normalTable(db,'snapshot'),'SQLite 缺少圆桌 snapshot 表，请选择圆桌备份。')
  check(db.prepare('PRAGMA quick_check(1)').get().quick_check==='ok','SQLite 完整性校验失败，请选择其他备份。')
  const hasImages=db.prepare('PRAGMA table_info(snapshot)').all().some(x=>x.name==='image_format')
  const info=db.prepare('SELECT octet_length(body) AS size,'+(hasImages?'image_format':'0 AS image_format')+' FROM snapshot WHERE id=1').get()
  check(info?.size,'资料库没有已保存的会话快照。')
  check([0,1].includes(info.image_format),'未知的 SQLite 图片格式，请升级圆桌后重试。')
  let budget=MAX_JSON-info.size
  check(budget>=0,maxReason)
  const images=new Map()
  let read
  const raw=JSON.parse(db.prepare('SELECT body FROM snapshot WHERE id=1').get().body,(_k,v)=>{
    if(!info.image_format||typeof v!=='string'||!v.startsWith(IMAGE_PREFIX))return v
    const id=v.slice(IMAGE_PREFIX.length)
    if(id.startsWith('literal:'))return id.slice(8)
    check(/^[0-9a-f]{64}$/.test(id),'旧图片索引格式无效。')
    if(!read){
      check(normalTable(db,'embedded_image'),'缺少 embedded_image 图片表，请选择其他备份。')
      read=db.prepare('SELECT data FROM embedded_image WHERE id=? AND octet_length(data)<=?')
    }
    if(!images.has(id)){
      const url=read.get(id,MAX_JSON)?.data
      check(typeof url==='string'&&digest(url)===id,'旧图片缺失或损坏，请选择其他备份。')
      images.set(id,url)
    }
    const data=images.get(id)
    budget-=Buffer.byteLength(data)-v.length
    check(budget>=0,maxReason)
    return data
  })
  let version='未知',origin
  if(normalTable(db,'roundtable_v040')){
    version='0.4.0 结构'
    const key=db.prepare('SELECT origin FROM roundtable_v040 LIMIT 1').get()?.origin
    if(validId(key))origin=digest('library:'+key)
  }else if(normalTable(db,'roundtable_v031'))version='0.3.1 结构'
  else if(normalTable(db,'roundtable_v03'))version='0.3.0 结构'
  return {raw,version,origin}
}
async function readDatabase(file,dir){
  file=canonical(file)
  // Open the original with SQLite only. A file copy would omit committed WAL pages.
  for(const suffix of ['-wal','-shm','-journal'])if(fs.existsSync(file+suffix))canonical(file+suffix)
  const folder=fs.mkdtempSync(path.join(dir,'.migration-'))
  const dest=path.join(folder,'snapshot.sqlite')
  let source,copy
  try{
    source=new DatabaseSync(file,{readOnly:true})
    source.exec('PRAGMA trusted_schema=OFF;PRAGMA query_only=ON;PRAGMA busy_timeout=2000')
    const start=Date.now()
    await backup(source,dest,{rate:512,progress:()=>{
      check(Date.now()-start<60000,'资料库仍在写入，请关闭旧版后重试。')
    }})
    copy=new DatabaseSync(dest,{readOnly:true})
    return decode(copy)
  }catch(e){
    if(e.public)throw e
    check(false,'SQLite 只读快照失败，请确认资料库完整、空间充足或关闭旧版后重试。')
  }finally{
    copy?.close();source?.close()
    for(const suffix of ['','-wal','-shm','-journal'])try{fs.unlinkSync(dest+suffix)}catch{}
    try{fs.rmdirSync(folder)}catch{}
  }
}
function readJSON(file){
  const size=fs.statSync(file).size
  check(size<=MAX_JSON,maxReason)
  try{
    const bytes=fs.readFileSync(file)
    check(bytes.length===size)
    return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))
  }catch{check(false,'JSON 不是完整的 UTF-8 文档，请检查编码、格式和来源。')}
}
function preferences(doc,p){
  return {...settings(p.preferences||{},true),...choice(doc.defaults)}
}
const configSide=(changes,key)=>Object.fromEntries(Object.entries(changes).map(([name,item])=>[name,item[key]]))
const compact=({id,at,name,rooms,people,messages,tasks,config})=>({id,at,name,rooms,people,messages,tasks,config})
function undo(doc,batch,prefs,db){
  const current=tables(doc),changes={},warnings=[],candidates=new Map()
  let skipped=0
  for(const item of batch.created){
    const row=current[item.kind].get(item.id)
    if(row&&fingerprint(doc,row)===item.hash)candidates.set(item.id,item.kind)
    else skipped++
  }
  // Only remove a closed set: references from retained rows keep dependencies,
  // transitively including versions, members, quotes and workflow participants.
  const all=groups.flatMap(kind=>doc[kind])
  const queue=all.filter(row=>!candidates.has(row.id))
  function retain(id){
    const kind=candidates.get(id)
    if(!kind)return
    candidates.delete(id);skipped++
    queue.push(current[kind].get(id))
  }
  for(const row of db.prepare('SELECT person,room FROM device_access').all()){retain(row.person);retain(row.room)}
  for(const row of db.prepare('SELECT artist FROM artist_thread').all())retain(row.artist)
  for(const key of Object.keys(prefs.layout?.rooms||{}))retain(key.split('.')[0])
  function visit(value){
    if(typeof value==='string')retain(value)
    else if(value&&typeof value==='object')for(const [key,item] of Object.entries(value)){retain(key);visit(item)}
  }
  visit(doc.reservations)
  // The user can create an avatar for A with artist B without changing A.
  // Artwork also includes historical requests, room links and earlier artists.
  if(normalTable(db,'artwork'))for(const row of db.prepare('SELECT body FROM artwork').iterate())visit(JSON.parse(row.body))
  for(let i=0;i<queue.length;i++)visit(queue[i])
  if(skipped)warnings.push('已保留或跳过 '+skipped+' 条已修改、已删除或仍有引用的记录。')
  for(const kind of groups)doc[kind]=doc[kind].filter(v=>candidates.get(v.id)!==kind)
  if(candidates.has(doc.currentId))doc.currentId=doc.rooms[0]?.id||''
  for(const [k,c] of Object.entries(batch.changes)){
    if(hash(prefs[k]??null)!==hash(c.after)){warnings.push('保留了导入后修改的设置（'+k+'）。');skipped++;continue}
    changes[k]={before:c.after,after:c.before}
    if(k==='model'||k==='effort')doc.defaults[k]=c.before
  }
  return {changes,remove:[...candidates.keys()],result:{skipped,warnings,rooms:current.rooms.size-doc.rooms.length,
    tasks:current.tasks.size-doc.tasks.length,messages:current.history.size-doc.history.length,people:current.people.size-doc.people.length}}
}
class Migration{
  constructor(store,options={}){
    this.store=store
    this.db=store.db
    this.options=options
    this.files=new Map()
    this.file=path.join(store.dir,'roundtable.sqlite')
    this.db.exec([
      'CREATE TABLE IF NOT EXISTS migration_map(source TEXT,kind TEXT,old TEXT,id TEXT,digest TEXT,members TEXT,PRIMARY KEY(source,kind,old,digest))',
      'CREATE TABLE IF NOT EXISTS migration_batch(id TEXT PRIMARY KEY,body TEXT NOT NULL,undone INTEGER DEFAULT 0)',
      'CREATE TABLE IF NOT EXISTS migration_pending(id TEXT PRIMARY KEY,body TEXT NOT NULL)'
    ].join(';'))
    if(!this.db.prepare('PRAGMA table_info(migration_map)').all().some(c=>c.name==='members'))
      this.db.exec('ALTER TABLE migration_map ADD COLUMN members TEXT')
  }
  progress(stage,percent){try{this.options.progress?.({stage,percent})}catch{}}
  target(){
    const db=this.db
    return hash([
      digest(db.prepare('SELECT body FROM snapshot WHERE id=1').get()?.body||''),
      db.prepare('SELECT DISTINCT person,room FROM device_access ORDER BY person,room').all(),
      db.prepare('SELECT DISTINCT artist FROM artist_thread ORDER BY artist').all(),
      normalTable(db,'artwork')?Array.from(db.prepare('SELECT body FROM artwork ORDER BY id').iterate(),row=>digest(row.body)):[]
    ])
  }
  discover(){
    this.files.clear()
    const result=[],seen=new Set()
    const add=(file,name,kind)=>{
      try{
        const real=canonical(file)
        if(seen.has(fileKey(real)))return
        seen.add(fileKey(real))
        const current=same(real,this.file)
        const id=randomUUID()
        this.files.set(id,{file:real,name})
        result.push({id,name,kind:current?'current':kind,current,modified:fs.statSync(real).mtimeMs})
      }catch{}
    }
    for(const {dir,name,kind} of [{dir:this.store.dir,name:'当前资料库',kind:'current'},...(this.options.roots||[])]){
      add(path.join(dir,'roundtable.sqlite'),name,kind)
      try{
        const backups=canonical(path.join(dir,'backups'),true)
        for(const item of fs.readdirSync(backups,{withFileTypes:true}))if(item.isFile()&&/\.sqlite$/i.test(item.name))
          add(path.join(backups,item.name),name+' · '+safeName(item.name),'backup')
      }catch{}
    }
    return result.sort((a,b)=>Number(b.current)-Number(a.current)||b.modified-a.modified)
  }
  async pick(kind){
    check(['directory','file','cards'].includes(kind))
    const directory=kind==='directory',cards=kind==='cards'
    const {canceled,filePaths}=await this.options.dialog.showOpenDialog(this.options.owner(),{
      title:directory?'选择圆桌资料目录':cards?'选择人物卡（可多选）或圆桌配置':'选择圆桌资料或配置',
      properties:[directory?'openDirectory':'openFile','dontAddToRecent',...(cards?['multiSelections']:[])],
      ...(directory?{}:{filters:[{name:'圆桌资料',extensions:cards?['json']:['sqlite','json']}]})
    })
    if(canceled||!filePaths.length)return null
    if(directory){
      const dir=canonical(filePaths[0],true)
      const file=path.join(dir,'roundtable.sqlite')
      check(fs.existsSync(file),'目录下缺少 roundtable.sqlite，请选择资料目录或直接选备份文件。')
      return this.open([file],'所选资料库')
    }
    return this.open(filePaths,cards&&filePaths.length>1?'人物卡（'+filePaths.length+' 张）':safeName(path.basename(filePaths[0])),cards)
  }
  async open(files,name,cards=false){
    this.progress('读取只读快照',10)
    const paths=[...new Set(files.map(p=>canonical(p)))]
    const file=paths[0],token=randomUUID()
    this.current=null
    if(paths.some(p=>same(p,this.file)))return {token,name,current:true,format:'当前资料库',version:'0.4.0',rooms:[],people:[],config:{},warnings:[],
      summary:{rooms:0,people:0,messages:0,files:0,existing:0,conflicts:[],warnings:[]}}
    let origin=digest('file:'+fileKey(file)),src
    if(!cards&&/\.sqlite$/i.test(file)){
      const {raw,version,origin:key}=await readDatabase(file,this.store.dir)
      src=sourceOf(raw,key||origin,{name,sqlite:true,version})
    }else{
      check(paths.every(p=>/\.json$/i.test(p)),'请选择 JSON 或 SQLite 文件。')
      check(paths.reduce((sum,p)=>sum+fs.statSync(p).size,0)<=MAX_JSON,maxReason)
      const raw=readJSON(file)
      if(paths.length===1&&(raw?.schema||raw?.zones))src=sourceOf(raw,origin,{name})
      else{
        const people=paths.map((f,i)=>{
          const item=i?readJSON(f):raw
          check(!item?.schema,'批量选择只支持独立人物卡 JSON。')
          return {...item,id:'card-'+digest(fileKey(f))}
        })
        src=sourceOf({schema:'roundtable-config',version:1,people},digest('cards'),{name})
        src.format='人物卡 JSON'
      }
    }
    this.progress('核对关系与冲突',50)
    const doc=this.store.load()
    check(doc,'请等待当前资料首次保存后重试。')
    const {summary}=merge(doc,src,{rooms:src.rooms.map(x=>x.id),people:src.people.map(x=>x.id),config:[]},this.ledger(src),{},this.policy())
    this.current={token,src,target:this.target()}
    this.progress('预览就绪',100)
    return {...preview(src,token),summary}
  }
  ledger(src){return this.db.prepare('SELECT kind,old,id,digest,members FROM migration_map WHERE source=?').all(src.origin)}
  policy(){return {restricted:new Set(this.db.prepare('SELECT DISTINCT person FROM device_access').all().map(r=>r.person))}}
  latest(){
    const row=this.db.prepare('SELECT body FROM migration_batch WHERE undone=0 ORDER BY rowid DESC LIMIT 1').get()
    return row?JSON.parse(row.body):null
  }
  guard(target){
    check(!this.options.busy?.(),'有任务正在进行，请等待结束后再合并或撤销。')
    check(target===this.target(),unchanged)
  }
  calculate(p,writing){
    const target=this.target(),doc=this.store.load()
    check(doc,'当前资料尚未保存，请稍后重试。')
    const prefs=preferences(doc,p)
    let plan,batch,origin
    if(p.batchId){
      batch=this.latest()
      check(writing&&batch?.id===p.batchId,'只能撤销最近一次未撤销的导入。')
      plan=undo(doc,batch,prefs,this.db)
    }else{
      check(this.current&&this.current.token===p.token,'来源已过期，请重新打开。')
      check(this.current.target===target,unchanged)
      const src=this.current.src
      origin=src.origin
      plan=merge(doc,src,p.selection,this.ledger(src),prefs,this.policy())
      if(!writing)return plan.summary
    }
    this.guard(target)
    const {changes,result}=plan
    for(const k of Object.keys(changes))check(Object.hasOwn(prefs,k),'无法确定现有配置，请重新打开设置。')
    if(!batch&&!plan.added.length&&!Object.keys(changes).length)return {result}
    compactSnapshot(doc)
    check(Buffer.byteLength(JSON.stringify(doc))<=MAX_JSON,maxReason)
    const current=tables(doc)
    const id=randomUUID()
    if(!batch){
      result.batchId=id
      batch={id,at:Date.now(),name:this.current.src.name,rooms:result.rooms,people:result.people,messages:result.messages,tasks:result.tasks,
        config:Object.keys(changes),changes,created:plan.added.map(({kind,id})=>({kind,id,hash:fingerprint(doc,current[kind].get(id))}))}
    }
    this.progress('备份当前资料',64)
    const location=recoveryPoint(this.db,this.store.dir)
    const before=configSide(changes,'before')
    if(Object.keys(changes).length){
      const copy=new DatabaseSync(location)
      try{
        // A restored database can contain the previous point's settings.
        // Refresh only this new backup, never the live or original database.
        copy.exec('BEGIN IMMEDIATE; CREATE TABLE IF NOT EXISTS migration_preferences (body TEXT NOT NULL); DELETE FROM migration_preferences')
        copy.prepare('INSERT INTO migration_preferences VALUES (?)').run(JSON.stringify(before))
        copy.exec('COMMIT')
      }finally{copy.close()}
      this.db.prepare('INSERT INTO migration_pending VALUES (?,?)').run(id,JSON.stringify(before))
    }
    this.prepared={id,target,origin,plan,batch,doc}
    this.progress('核对提交内容',82)
    return {id,doc,result,changes}
  }
  commit(id){
    const tx=this.prepared
    check(tx&&id===tx.id,'本次导入未准备完成。')
    const {target,plan,origin,batch,doc}=tx
    this.guard(target)
    this.store.save(doc,db=>{
      if(plan.remove){
        const drop=db.prepare('DELETE FROM migration_map WHERE id=?')
        for(const key of plan.remove)drop.run(key)
        db.prepare('UPDATE migration_batch SET undone=1 WHERE id=?').run(batch.id)
      }else{
        const put=db.prepare('INSERT OR REPLACE INTO migration_map(source,kind,old,id,digest,members) VALUES (?,?,?,?,?,?)')
        for(const item of plan.added)put.run(origin,item.kind,item.old,item.id,item.digest,item.members||null)
        db.prepare('INSERT INTO migration_batch(id,body) VALUES (?,?)').run(id,JSON.stringify(batch))
      }
      db.prepare('DELETE FROM migration_pending WHERE id=?').run(id)
    },()=>this.guard(target))
    this.committed=tx.id
    this.prepared=this.current=null
    this.progress('已保存',100)
    return plan.result
  }
  export(p){
    const doc=this.store.load()
    check(doc&&Array.isArray(p.people)&&Array.isArray(p.config))
    const prefs=settings(preferences(doc,p))
    check(p.config.every(k=>keys.includes(k)&&Object.hasOwn(prefs,k)))
    const config=Object.fromEntries(p.config.map(k=>[k,prefs[k]]))
    const people=doc.people.filter(x=>p.people.includes(x.id)).map(x=>({id:x.id,...portableCard(x,doc)}))
    check(people.length===new Set(p.people).size&&people.length+p.config.length>0,'请重新选择人物或配置。')
    return this.options.exportJson('圆桌配置.json',{schema:'roundtable-config',version:1,config,people})
  }
  async invoke(op,p={}){
    try{
      if(op==='committed')return !!p.id&&p.id===this.committed
      if(op==='abort'){
        check(validId(p.id))
        this.db.prepare('DELETE FROM migration_pending WHERE id=?').run(p.id)
        if(this.prepared?.id===p.id)this.prepared=null
        return
      }
      const row=this.db.prepare('SELECT id,body FROM migration_pending LIMIT 1').get()
      if(op==='recover'){
        if(!row)this.prepared=null
        return row?{id:row.id,before:JSON.parse(row.body)}:null
      }
      if(op==='last'){const latest=this.latest();return latest?compact(latest):null}
      if(op==='commit')return this.commit(p.id)
      check(!this.prepared&&!row,'还有未完成的导入，请先完成或重新打开圆桌。')
      if(op==='close'){if(this.current?.token===p.token)this.current=null;return}
      if(op==='discover')return this.discover()
      if(op==='pick')return await this.pick(p.kind)
      if(op==='open'){
        const source=this.files.get(p.id)
        check(source,'来源失效，请重新查找。')
        return await this.open([source.file],source.name)
      }
      if(op==='estimate'||op==='prepare')return this.calculate(p,op==='prepare')
      if(op==='export')return await this.export(p)
      check(false)
    }catch(error){
      if(error.public)throw error
      throw Error(op==='prepare'||op==='commit'?'无法写入恢复点或资料库，原记录已保留。请检查空间及权限。':
        op==='export'?'无法保存配置，请检查空间及权限。':'无法读取圆桌资料，请核对格式、文件状态和权限。')
    }
  }
}
module.exports={Migration,readDatabase}
