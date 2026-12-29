'use strict'
// Private to this installation and current Windows user. Never infer authorship
// from a public job's "external" flag. No project data, images or chat logs here.
const path=require('node:path'),fs=require('node:fs')
const {safeStorage}=require('electron')
const {createHash,randomUUID}=require('node:crypto')
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
function replaceReceipt(temp,file){
 // Same synchronous contract as the registry. Only transient sharing failures
 // get the bounded retry; leave both files intact if the last rename fails.
 const delays=[6,12,24,48,80]
 for(let i=0;;i++){
  try{return fs.renameSync(temp,file)}
  catch(e){
   if(process.platform!=='win32'||!['EPERM','EBUSY','EACCES'].includes(e.code))throw e
   if(i>=delays.length)throw Object.assign(Error('本机绘画凭据仍被占用或无权写入（'+e.code+'）。已保留上次记录与临时文件，请检查占用及写入权限。',{cause:e}),{code:e.code})
   Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,delays[i])
  }
 }
}
class Records {
 constructor(workspace){
  this.dir=path.join(require('./ink-paths.cjs').canonical(path.dirname(workspace)),'ink-receipts')
  this.memory=new Map()
 }
 path(id){
  if(!/^[a-f0-9-]{36}$/.test(id))throw Error('无效的绘画编号')
  return path.join(this.dir,id+'.bin')
 }
 save(m){
  // Callers update m in place. On any failed write, reload the last durable
  // receipt on demand rather than authorizing with an uncommitted mutation.
  this.memory.delete(m.id)
  fs.mkdirSync(this.dir,{recursive:true,mode:0o700})
  if(!safeStorage.isEncryptionAvailable())throw Error('当前系统无法保护本机绘画记录，已停止启动')
  const file=this.path(m.id),temp=file+'.'+randomUUID()
  const bytes=safeStorage.encryptString(JSON.stringify(m))
  if(bytes.length>524288)throw Error('创作记录超过本机限制')
  fs.writeFileSync(temp,bytes,{flag:'wx',mode:0o600})
  replaceReceipt(temp,file)
  this.memory.set(m.id,m)
 }
 get(j){
  if(j.external)return
  let m=this.memory.get(j.id)
  if(!m){
   try{
    const file=this.path(j.id)
    if(fs.lstatSync(file).size>524288)return
    m=JSON.parse(safeStorage.decryptString(fs.readFileSync(file)))
    this.memory.set(j.id,m)
   }catch{return}
  }
  if(m.id!==j.id||m.token!==j.token||m.mode!==j.mode||m.engine!==j.engine||
     m.parentId!==j.parentId||m.source!==j.source||m.planned!==!!j.planned)return
  return m
 }
 // Store only compact integrity receipts for the boundaries at which the
 // worker may freeze a partial batch. The actual marks stay in 手稿.json.
 authorize(m,batch){
  const {phase,strokes}=batch,step=Math.max(1,Math.floor(strokes.length/16))
  const proofs={}
  for(let i=step;i<strokes.length;i+=step)proofs[i]=digest(strokes.slice(0,i))
  proofs[strokes.length]=digest(strokes)
  m.batches.push({phase,count:strokes.length,proofs})
  this.save(m)
 }
 begin(q,token,plan){
  const replay=q.engine==='replay'
  const m={id:q.id,token,source:q.source,parentId:q.parentId,engine:replay?'dragon':q.engine,
   mode:replay?'replay':'live',planned:!!plan,name:q.name,artist:q.artist,roomId:q.roomId,interaction:q.interaction,artistId:q.artistId}
  if(plan){
   if(plan.workId){
    m.workId=plan.workId;m.requestId=plan.requestId;m.feedbackVersion=plan.feedbackVersion
   }
   m.prompt=plan.prompt;m.model=plan.model;m.effort=plan.effort
   m.batches=plan.history.map(b=>({phase:b.phase,count:b.strokes.length,proofs:{[b.strokes.length]:digest(b.strokes)}}))
   m.revision=plan.revision
   if(plan.doc){m.documentId=plan.doc.id;m.stages=plan.stages;m.strokesOnly=plan.strokesOnly;m.references=plan.references}
  }
  this.save(m)
 }
 finish(j){
  const m=this.get(j)
  if(!m?.prompt||j.status!=='completed')return
  delete m.prompt;delete m.batches;delete m.revision
  this.save(m)
 }
 restore(m,j,base){
  if(!m?.planned||!m.prompt||!Array.isArray(m.batches))throw Error('找不到经本机确认的创作记录')
  const history=[]
  if(!base){
   if(j.count>0||j.checkpointCount>0)throw Error('手稿已移动，请先恢复原件')
   return {history}
  }
  if(fs.statSync(base).size>12000000)throw Error('手稿大小异常')
  const doc=JSON.parse(fs.readFileSync(base,'utf8'))
  const strokes=doc.strokes
  if(doc.w!==1000||doc.h!==1000||doc.src||doc.paper!=='plain'||!Array.isArray(strokes)||
    strokes.length<j.checkpointCount||!strokes.length&&j.count)throw Error('保存的手稿不完整，已停止续画')
  let start=0
  for(const entry of m.batches){
   if(start>=strokes.length)break
   const marks=strokes.slice(start,start+entry.count)
   if(digest(marks)!==entry.proofs[marks.length])throw Error('手稿笔迹与已确认批次不一致，无法续画')
   history.push({phase:entry.phase,strokes:marks,done:false})
   start+=marks.length
  }
  if(start!==strokes.length)throw Error('手稿中存在未验证的笔迹')
  return {history,baseDigest:digest(doc)}
 }
}
module.exports={Records}
