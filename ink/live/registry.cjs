'use strict'
// Per-user, data-only registry. Never use values in a job as module, executable
// or socket names. Named pipe suffixes and project folders are UUIDs.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),net=require('node:net')
const {randomUUID,createHash}=require('node:crypto')
const {canonical}=require('../../electron/ink-paths.cjs')
const home=process.env.ROUNDTABLE_INK_TEST_HOME||process.env.LOCALAPPDATA||os.homedir()
const root=path.join(fs.existsSync(home)?canonical(home):path.resolve(home),'RoundtableInk','v1')
const valid=id=>typeof id==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(id)
function folder(id){
 if(!valid(id))throw Error('无效的绘画编号')
 return path.join(root,id)
}
function allocate(){
 fs.mkdirSync(root,{recursive:true,mode:0o700})
 canonical(root)
 const id=randomUUID()
 fs.mkdirSync(folder(id),{mode:0o700})
 return id
}
function pipe(id){
 const dir=folder(id)
 return process.platform==='win32'?'\\\\.\\pipe\\roundtable-ink-'+id:path.join(dir,'live.sock')
}
const binding=()=>process.env.CODEX_THREAD_ID?createHash('sha256').update(process.env.CODEX_THREAD_ID).digest('hex'):undefined
const active=j=>['starting','running','paused'].includes(j?.status)
// A Windows reader can briefly deny delete-sharing during atomic replace.
// Retry the very same temporary file; never unlink or truncate the old state.
function replaceTemp(temp,file){
 const delays=[6,12,24,48,80]
 for(let i=0;;i++){
  try{return fs.renameSync(temp,file)}
  catch(e){
   if(process.platform!=='win32'||!['EPERM','EBUSY','EACCES'].includes(e.code))throw e
   if(i>=delays.length)throw Object.assign(Error('绘画记录 '+path.basename(file)+' 仍被占用或无权更新（'+e.code+'）。已保留上次记录与临时文件，请检查占用及写入权限。',{cause:e}),{code:e.code})
   Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,delays[i])
  }
 }
}
function save(id,key,data){
 const file=path.join(folder(id),key+'.json'),temp=file+'.'+randomUUID()
 fs.writeFileSync(temp,JSON.stringify(data),{flag:'wx',mode:0o600})
 replaceTemp(temp,file)
}
function read(id,key='job'){
 const file=path.join(folder(id),key+'.json')
 const s=fs.lstatSync(file)
 if(!s.isFile()||s.size>65536)throw Error('任务登记异常')
 return JSON.parse(fs.readFileSync(canonical(file),'utf8'))
}
function job(id){
 const j=read(id)
 if(j.id!==id||!['oil','dragon','poster'].includes(j.engine)||!Number.isInteger(j.pid)||j.pid<1||
    typeof j.phase!=='string'||typeof j.external!=='boolean'||!(/^[0-9a-f]{64}$/.test(j.token))||
    !['live','replay'].includes(j.mode))throw Error('无效的任务登记')
 if(j.revision)revision(j.revision)
 if(active(j)){
  try{process.kill(j.pid,0)}catch(e){
   if(e.code==='ESRCH'){j.status='interrupted';j.phase='绘图进程已退出'}
  }
 }
 return j
}
function list(){
 if(!fs.existsSync(root))return []
 return fs.readdirSync(root,{withFileTypes:true}).filter(x=>x.isDirectory()&&valid(x.name)).map(x=>{
  try{return job(x.name)}catch{return null}
 }).filter(Boolean).sort((a,b)=>b.createdAt-a.createdAt)
}
function request(j,action,payload){
 return new Promise((resolve,reject)=>{
  const socket=net.createConnection(pipe(j.id))
  let data=''
  const fail=()=>{socket.destroy();reject(Error('绘图进程未响应，状态以引擎回执为准'))}
  socket.setTimeout(2000,fail)
  socket.setEncoding('utf8')
  socket.on('error',fail)
  socket.once('connect',()=>socket.write(JSON.stringify({token:j.token,action,payload})+'\n'))
  socket.on('data',s=>{
   data+=s
   if(data.length>1800000)return fail()
   if(data.includes('\n')){
    try{
     const r=JSON.parse(data)
     if(r.error)reject(Error(r.error));else resolve(r)
     socket.destroy()
    }catch{fail()}
   }
  })
  socket.on('close',()=>{if(!data.includes('\n'))fail()})
 })
}
function revision(q){
 const note=typeof q?.note==='string'?q.note.trim():''
 if(!note||note.length>2000)throw Error('改稿意见需为 1–2000 字')
 let region
 if(q.region!=null){
  const {x,y,w,h}=q.region
  if(![x,y,w,h].every(Number.isFinite)||x<0||y<0||w<=0||h<=0||x+w>1.000001||y+h>1.000001)throw Error('请在画布内选择区域')
  region={x,y,w,h}
 }
 return {note,region,strictRegion:!!region&&q.strictRegion===true}
}
module.exports={active,valid,folder,allocate,pipe,binding,save,read,job,list,request,revision}
