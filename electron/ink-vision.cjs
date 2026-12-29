'use strict'
// This store contains only the exact images submitted to a painter. It does
// not index user-selected originals, service credentials, or generated output.
const {DatabaseSync}=require('node:sqlite')
const fs=require('node:fs'),path=require('node:path')
const {randomUUID}=require('node:crypto')
const {canonical,destination}=require('./ink-paths.cjs')
const {hash,asBytes,check,range,region,dataImage,available}=require('./ink-documents.cjs')
const fields=['url','crop','marked']
const key=id=>typeof id==='string'&&id.trim()&&id.length<=200&&!/[\x00-\x1f]/.test(id)
function validMarks(list=[]){
 check(Array.isArray(list)&&list.length<=1024,'单次最多 1024 条批注')
 let points=0
 return list.map(s=>{
  check(s&&typeof s.color==='string'&&/^#[0-9a-f]{6}$/i.test(s.color)&&range(s.width,.000001,1),'批注颜色或线宽无效')
  check(Array.isArray(s.points)&&s.points.length&&(points+=s.points.length)<=100000,'批注点数无效或过多')
  check(s.points.every(p=>Array.isArray(p)&&p.length===2&&p.every(v=>range(v,0,1))),'批注坐标超出当前画面')
  return {color:s.color,width:s.width,points:s.points}
 })
}
class Visions {
 constructor(workspace){
  const home=canonical(path.dirname(workspace))
  this.dir=path.join(home,'ink-inputs')
  fs.mkdirSync(this.dir,{recursive:true,mode:0o700});canonical(this.dir)
  this.temps=new Set()
  // A crash can bypass the per-turn finally. Only reclaim our own unique,
  // transient PNG names; never walk subdirectories or remove arbitrary files.
  for(const name of fs.readdirSync(this.dir)){
   if(!/^frame-[a-f0-9-]{36}\.png$/.test(name))continue
   try{
    const file=path.join(this.dir,name),s=fs.lstatSync(file)
    if(s.isFile()&&Date.now()-s.mtimeMs>3600000)fs.unlinkSync(file)
   }catch{}
  }
  this.db=new DatabaseSync(destination(path.join(home,'ink-vision.sqlite')))
  this.db.exec('PRAGMA synchronous=FULL; PRAGMA busy_timeout=4000; PRAGMA secure_delete=ON;'+
   'CREATE TABLE IF NOT EXISTS image (digest TEXT PRIMARY KEY,data BLOB NOT NULL);'+
   'CREATE TABLE IF NOT EXISTS frame (id TEXT PRIMARY KEY,work TEXT NOT NULL,meta TEXT NOT NULL,url TEXT,crop TEXT,marked TEXT,latest INTEGER NOT NULL DEFAULT 1,star INTEGER NOT NULL DEFAULT 0);'+
   'CREATE UNIQUE INDEX IF NOT EXISTS last_frame ON frame(work) WHERE latest=1;'+
   'CREATE INDEX IF NOT EXISTS stars ON frame(work,star);'+
   'CREATE INDEX IF NOT EXISTS frame_full ON frame(url);CREATE INDEX IF NOT EXISTS frame_crop ON frame(crop);CREATE INDEX IF NOT EXISTS frame_marks ON frame(marked);')
 }
 async input(host,p){
  const {workId,requestId,documentId,feedbackVersion,sourceId,artistId,artist,revision}=p
  check(key(workId),'请先指定作品')
  const marks=validMarks(p.marks)
  if(marks.length&&p.markRevision!=null)check(p.markRevision===revision,'画面版本已改变，请重新定位批注')
  if(marks.length&&p.path&&p.markJobId)check(p.markJobId===sourceId,'图片版本已改变，请重新定位批注')
  const docs=host.docs
  let frame,doc
  if(p.path){
   const input=dataImage(host.store,p.path)
   frame=await docs.sheet.call('marked',{input,marks})
   available(host.store,p.path)
  }else{
   check(documentId&&Number.isSafeInteger(revision),'查看画面需要匹配的作品版本')
   doc=docs.get(documentId,revision)
   frame=await docs.render(doc,{max:1152,region:region(p.region)})
   if(marks.length)frame.marked=(await docs.sheet.call('marked',{input:frame.url,marks})).marked
   docs.get(documentId,revision)
  }
  check(frame.url&&(!marks.length||frame.marked),'未能生成送给画师的画面')
  const layer=p.layer||doc?.layers.at(-1)
  const info={revision:revision??0,count:doc?.strokes.length||0,stage:p.stage||0,batch:p.batch||0,
   layerId:layer?.id||'',layerName:layer?.name||'成图',medium:layer?.medium||'image',
   requestId,feedbackVersion,sourceId,artistId,artist,jobId:p.jobId}
  const t=Date.now()
  let sent
  return {...this.files(frame),onSubmitted:()=>sent??=this.submitted(workId,frame,info),
   onReceipt:(result={})=>{
    if(!sent)return
    const {actualModel,actualEffort,usage}=result||{}
    return this.receipt(workId,sent.id,{actualModel,actualEffort,usage,elapsedMs:Date.now()-t})
   }}
 }
 files(frame){
  const files=[],paths=[]
  const close=()=>{
   for(const file of paths){
    if(this.temps.has(file))try{fs.unlinkSync(file);this.temps.delete(file)}catch{}
   }
  }
  try{
   for(const k of fields){
    if(!frame[k])continue
    check(/^data:image\/png;base64,/.test(frame[k]),'预览必须为本地 PNG')
    const file=path.join(this.dir,'frame-'+randomUUID()+'.png')
    fs.writeFileSync(file,asBytes(frame[k]),{flag:'wx',mode:0o600})
    paths.push(file);this.temps.add(file)
    files.push({path:file,isImage:true,name:{url:'画面全图',crop:'原尺寸选区',marked:'批注示意图（仅指示位置，勿照画）'}[k]})
   }
   return {files,close}
  }catch(e){close();throw e}
 }
 change(fn){
  const db=this.db
  db.exec('BEGIN IMMEDIATE')
  try{
   const out=fn()
   db.exec('DELETE FROM frame WHERE latest=0 AND star=0;'+
    'DELETE FROM image WHERE NOT EXISTS(SELECT 1 FROM frame WHERE url=image.digest OR crop=image.digest OR marked=image.digest);COMMIT')
   return out
  }catch(e){if(db.isTransaction)db.exec('ROLLBACK');throw e}
 }
 submitted(work,frame,meta){
  check(key(work),'缺少作品标识')
  if(!frame.url&&!frame.marked)return
  const db=this.db
  const info={...meta,workId:work,id:randomUUID(),at:Date.now(),attached:true,crop:!!frame.crop,marked:!!frame.marked,replied:false}
  this.change(()=>{
   const digests=fields.map(k=>{
    if(!frame[k])return null
    const data=asBytes(frame[k]),digest=hash(data)
    db.prepare('INSERT OR IGNORE INTO image VALUES(?,?)').run(digest,data)
    return digest
   })
   db.prepare('UPDATE frame SET latest=0 WHERE work=? AND latest=1').run(work)
   db.prepare('INSERT INTO frame(id,work,meta,url,crop,marked) VALUES(?,?,?,?,?,?)').run(info.id,work,JSON.stringify(info),...digests)
  })
  return info
 }
 receipt(work,id,patch={}){
  if(!id||!this.db)return
  const record=this.db.prepare('SELECT meta FROM frame WHERE work=? AND id=?').get(work,id)
  if(!record)return
  const info={...JSON.parse(record.meta),...patch,replied:true}
  this.db.prepare('UPDATE frame SET meta=? WHERE work=? AND id=?').run(JSON.stringify(info),work,id)
  return info
 }
 read(work,id){
  check(key(work),'缺少作品标识')
  const db=this.db
  const row=id?db.prepare('SELECT * FROM frame WHERE work=? AND id=?').get(work,id):db.prepare('SELECT * FROM frame WHERE work=? AND latest=1').get(work)
  const favorites=db.prepare('SELECT meta FROM frame WHERE work=? AND star=1 ORDER BY rowid DESC').all(work).map(r=>JSON.parse(r.meta))
  if(!row)return {favorites}
  const view={vision:JSON.parse(row.meta),favorites}
  for(const k of fields){
   if(!row[k])continue
   const item=db.prepare('SELECT data FROM image WHERE digest=?').get(row[k])
   check(item&&hash(item.data)===row[k],'当次送图记录已损坏，无法显示真实输入')
   view[k]='data:image/png;base64,'+Buffer.from(item.data).toString('base64')
  }
  return view
 }
 favorite(work,id,keep){
  check(key(work)&&key(id)&&typeof keep==='boolean','请选择待收藏的画面')
  this.change(()=>{
   const row=this.db.prepare('UPDATE frame SET star=? WHERE work=? AND id=?').run(+keep,work,id)
   check(row.changes===1,'这次输入已更新，请重新打开画师上次看图')
  })
  return this.read(work,keep?id:undefined)
 }
 close(){
  for(const file of this.temps)try{fs.unlinkSync(file)}catch{}
  this.temps.clear()
  this.db?.close();this.db=null
 }
}
module.exports={Visions,validMarks}
