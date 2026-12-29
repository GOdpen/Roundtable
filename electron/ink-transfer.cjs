'use strict'
// Data only. There is no extraction to caller-controlled names. Image entries
// are keyed by content, documents get fresh local UUIDs, no authority travels.
const {randomUUID}=require('node:crypto')
const {gzip,gunzip}=require('node:zlib')
const {promisify}=require('node:util')
const {dialog,nativeImage}=require('electron')
const fs=require('node:fs'),path=require('node:path')
const {canonical,destination}=require('./ink-paths.cjs')
const {fromData,linked,available,hash,check}=require('./ink-documents.cjs')
const MAX=300*1024*1024,kind='Roundtable Artwork 3'
const filters=[{name:'圆桌作品迁移包',extensions:['rtink']}]
const describe=n=>(n/1024/1024).toFixed(2)+' MB'
function collect(host,ids,include=false){
 check(Array.isArray(ids)&&ids.length>=1&&ids.length<=100,'请选择 1–100 幅作品')
 const assets={},documents=[],files=[],missing=[],proof=[],paths=new Map()
 let bytes=0
 for(const id of new Set(ids)){
  const d=host.docs.get(id)
  const {format,name,width,height,layers,strokes}=d
  for(const x of linked(d)){
   if(paths.has(x))continue
   let file
   try{file=available(host.store,x)}catch{missing.push(name+' · '+x);continue}
   const b=fs.readFileSync(file),digest=hash(b)
   paths.set(x,digest)
   if(Object.hasOwn(assets,digest))continue
   bytes+=b.length
   check(bytes<=MAX,'所选素材超过 300 MB，请分批迁移')
   assets[digest]={suffix:path.extname(file).toLowerCase(),body:include?b.toString('base64'):undefined}
   files.push(path.basename(file)+' · '+describe(b.length))
  }
  const doc={format,name,width,height,paper:d.paper,paperColor:d.paperColor,layers,strokes,background:paths.get(d.background),references:d.references.map(f=>paths.get(f))}
  const body=JSON.stringify(doc),size=Buffer.byteLength(body)
  bytes+=size
  check(bytes<=MAX,'迁移内容超过 300 MB，请分批迁移')
  files.push(name+' · v'+d.revision+' · '+layers.length+' 层 · '+strokes.length+' 笔 · '+describe(size))
  proof.push([id,d.revision,hash(body)])
  documents.push(doc)
 }
 return {files,missing,bytes,documents:documents.length,proof:hash(JSON.stringify(proof)),data:{kind,documents,assets}}
}
async function pack(host,p){
 const t=host.packTicket
 check(t&&t.ticket===p.ticket,'请先预览迁移清单')
 const pick=await dialog.showSaveDialog(host.owner(),{title:'另存作品迁移包',defaultPath:'圆桌作品.rtink',filters,properties:['showOverwriteConfirmation']})
 if(pick.canceled||!pick.filePath)return false
 const out=destination(pick.filePath)
 check(/\.rtink$/i.test(out)&&!out.toLowerCase().startsWith(host.docs.root.toLowerCase()+path.sep),'请选择作品库以外的 .rtink 文件')
 const r=collect(host,t.ids,true)
 check(!r.missing.length&&r.proof===t.proof,'作品或素材已变化，请重新核对迁移清单')
 const data=await promisify(gzip)(Buffer.from(JSON.stringify(r.data)),{level:4})
 const temp=out+'.'+randomUUID()
 try{
  await fs.promises.writeFile(temp,data,{flag:'wx',mode:0o600})
  await fs.promises.rename(temp,out)
 }catch(e){try{await fs.promises.unlink(temp)}catch{}throw e}
 host.packTicket=null
 return true
}
async function unpack(host){
 const pick=await dialog.showOpenDialog(host.owner(),{title:'导入作品迁移包',filters,properties:['openFile']})
 if(pick.canceled||!pick.filePaths?.length)return []
 const file=canonical(pick.filePaths[0]),stat=fs.lstatSync(file)
 check(stat.isFile()&&stat.size<=MAX*1.5&&/\.rtink$/i.test(file),'请选择有效的 .rtink 迁移包')
 const bytes=await promisify(gunzip)(await fs.promises.readFile(file),{maxOutputLength:MAX*1.5})
 const data=JSON.parse(bytes.toString('utf8'))
 check(data?.kind===kind&&Array.isArray(data.documents)&&data.documents.length>0&&data.documents.length<=100,'无法识别迁移包版本')
 const assets=new Map()
 const resolve=id=>{
  if(assets.has(id))return id
  check(typeof id==='string'&&/^[a-f0-9]{64}$/.test(id),'迁移包图片编号无效')
  const a=data.assets[id]
  check(a&&['.png','.jpg','.jpeg','.webp'].includes(a.suffix)&&typeof a.body==='string','图片类型无效')
  const b=Buffer.from(a.body,'base64')
  check(b.length<=120*1024*1024&&hash(b)===id&&!nativeImage.createFromBuffer(b).isEmpty(),'图片损坏或内容校验失败')
  assets.set(id,{b,suffix:a.suffix})
  return id
 }
 const queue=data.documents.map(x=>{
  check(x.format==='RTInk-3'&&Array.isArray(x.references)&&x.references.length<=24,'单幅作品格式不正确')
  const d=fromData(x)
  d.references=x.references.map(resolve)
  if(x.background!=null)d.background=resolve(x.background)
  return d
 })
 for(const [id,a] of assets)assets.set(id,host.docs.asset(a.b,a.suffix))
 const written=[]
 try{
  for(const d of queue){
   d.references=d.references.map(k=>assets.get(k))
   if(d.background)d.background=assets.get(d.background)
   host.docs.persist(d);written.push(d)
  }
 }catch(e){
  for(const d of written)try{fs.unlinkSync(host.docs.path(d.id))}catch{}
  throw e
 }
 return queue.map(d=>host.docs.snapshot(d))
}
async function transfer(host,op,p){
 if(op==='pack')return pack(host,p)
 if(op==='unpack')return unpack(host)
 const {files,missing,bytes,documents,proof}=collect(host,p.ids)
 const ticket=randomUUID()
 host.packTicket={ticket,ids:p.ids,proof}
 return {ticket,files,missing,bytes,documents}
}
module.exports={transfer}
