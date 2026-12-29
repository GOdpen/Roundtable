'use strict'
const net=require('node:net'),fs=require('node:fs'),path=require('node:path')
const {randomBytes}=require('node:crypto')
const registry=require('./registry.cjs')
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))
function checkBatch(b){
 const keys=(o,a)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).every(k=>a.includes(k))
 if(!keys(b,['phase','strokes','done'])||typeof b.phase!=='string'||!b.phase.trim()||b.phase.length>40||
   !Array.isArray(b.strokes)||!b.strokes.length||b.strokes.length>200||
   (b.done!==undefined&&typeof b.done!=='boolean'))throw Error('画师返回的批次无效')
 for(const s of b.strokes){
  if(!keys(s,['color','points','width','opacity','kind'])||
    typeof s.color!=='string'||!/^#[0-9a-f]{6}$/i.test(s.color)||
    !Number.isFinite(s.width)||s.width<.1||s.width>250||
    !Number.isFinite(s.opacity)||s.opacity<0||s.opacity>1||
    ![undefined,'pen','eraser'].includes(s.kind)||
    !Array.isArray(s.points)||!s.points.length||s.points.length>100||
    !s.points.every(p=>Array.isArray(p)&&p.length===2&&p.every(n=>Number.isFinite(n)&&n>=0&&n<=1000)))throw Error('画师返回的笔迹不符合龙墨约束')
 }
 return b
}
class Job {
 constructor(options={},launch={}){
  const id=launch.id||registry.allocate()
  this.dir=registry.folder(id)
  const parentId=launch.parentId||(!launch.id?process.env.INK_PARENT_ID:undefined)
  const parent=parentId?registry.job(parentId):null
  if(parent?.binding&&parent.binding!==registry.binding()&&!launch.id)throw Error('改稿需要在原作者会话中继续')
  this.j={id,mode:'live',status:'starting',phase:'启动引擎',count:0,total:0,seq:0,createdAt:Date.now(),
   version:parent?parent.version+1:1,parentId:parent?.id,...options,artist:launch.artist,
   pid:process.pid,token:launch.token||randomBytes(32).toString('hex'),binding:registry.binding(),external:!launch.id}
  this.server=net.createServer(socket=>this.connect(socket))
  this.server.maxConnections=8
  this.lastView=0
  this.touch=0
 }
 connect(socket){
  socket.setTimeout(2500,()=>socket.destroy())
  socket.setEncoding('utf8')
  let data='',sent=false
  socket.on('error',()=>socket.destroy())
  socket.on('data',v=>{
   if(sent)return
   data+=v
   if(data.length>1400000)return socket.destroy()
   if(!data.includes('\n'))return
   sent=true
   try{
    const q=JSON.parse(data)
    if(q.token!==this.j.token)return socket.destroy()
    if(!this.j.external&&q.action!=='watch')throw Error('仅本机创作窗口可操作')
    socket.end(JSON.stringify(this.action(q.action,q.payload))+'\n')
   }catch(e){socket.end(JSON.stringify({error:e.message})+'\n')}
  })
 }
 action(key,payload){
  const j=this.j
  if(key==='watch'){
   this.lastView=Date.now()
   return {seq:j.seq,url:payload!==j.seq?this.url:undefined,count:j.count,phase:j.phase,total:j.total,status:j.status}
  }
  if(!registry.active(j)||this.done)throw Error('本次绘制已结束')
  if(key==='speed'&&j.mode==='replay'&&[.5,1,2,4].includes(payload)){
   this.set({speed:payload})
  }else if(key==='batch'&&j.awaiting&&payload.stage===j.awaiting){
   this.batch=checkBatch(payload.batch);this.set({awaiting:undefined})
  }else if(key==='fault'&&j.awaiting){
   this.fault=String(payload).slice(0,400)
  }else if(key==='seek'&&j.mode==='replay'&&Number.isInteger(payload)&&payload>=0&&payload<=j.total){
   this.lastView=Date.now()
   this.seek=payload
  }else if(key==='resume'&&j.status==='paused'&&!this.pending){
   if(j.mode==='replay'&&j.count>=j.total)this.restart=true
   this.set({status:'running',phase:this.beforePause||'继续绘制'})
  }else if(key==='pause'&&j.status!=='paused'&&!this.pending){
   this.pending='pause'
  }else if(key==='cancel'||key==='revise'&&j.mode==='live'){
   if(this.pending&&this.pending!=='pause')throw Error('正在结束本次绘制')
   if(key==='revise')this.revision=registry.revision(payload)
   this.pending=key
  }else throw Error('当前绘制状态不支持此操作')
  return {ok:true}
 }
 set(fields,force=true){
  Object.assign(this.j,fields,{updatedAt:Date.now()})
  if(force||this.j.updatedAt-this.touch>=400){
   this.touch=this.j.updatedAt
   registry.save(this.j.id,'job',this.j)
  }
 }
 get watching(){return Date.now()-this.lastView<3500}
 async bind(page){
  await page.exposeFunction('__inkStep',async(n,total,phase,url,w,h)=>{
   await this.step(n,total,phase,url,w,h)
   return this.watching
  })
  // Trusted fixed helper only. Preserve the studios' restrictive script-src.
  await page.evaluate(fs.readFileSync(path.join(__dirname,'surface.js'),'utf8'))
  this.capture=()=>page.evaluate(()=>window.InkLive.capture?.())
 }
 async step(count=this.j.count,total=this.j.total,phase=this.j.phase,url,width,height){
  if(!url&&this.watching&&this.capture&&!this.url)url=await this.capture().catch(()=>null)
  if(url)this.url=url
  const j=this.j
  this.set({count,total,phase,seq:j.seq+(url?1:0),width:width||j.width,height:height||j.height},phase!==j.phase)
  await this.gate()
 }
 async gate(){
  const j=this.j
  do{
   if(this.pending){
    const action=this.pending
    if(this.checkpoint&&j.seq+':'+j.count!==this.savedCount){
     try{await this.checkpoint();this.savedCount=j.seq+':'+j.count}
     catch(e){this.set({error:'检查点未保存：'+e.message.slice(0,240)})}
    }
    if(action!==this.pending)continue
    this.pending=null
    if(action==='pause'){
     this.beforePause=j.phase
     this.set({status:'paused',phase:'已在绘制边界暂停'})
    }else{
     this.done=true
     if(action==='revise'){
      const revision={...this.revision,at:Date.now(),count:j.count,received:false}
      this.set({status:'revision',phase:j.external?'等待原画师接收意见':'待确认下一版本',revision})

     }else this.set({status:'cancelled',phase:'已在绘制边界取消'})
     throw Error('INK_STOP '+j.id+' '+j.status)
    }
   }
   if(this.pending)continue
   if(j.status!=='paused'||this.seek!=null)break
   if(j.mode==='replay'&&Date.now()-this.lastView>180000){this.done=true;this.set({status:'completed',phase:'回放已关闭'});throw Error('回放已关闭')}
   await sleep(60)
  }while(true)
 }
 async run(fn){
  const j=this.j
  await new Promise((res,rej)=>{this.server.once('error',rej);this.server.listen(registry.pipe(j.id),res)})
  this.server.unref()
  try{
   this.set({status:'running',phase:'准备画布'})
   const result=await fn(this)
   this.done=true
   this.set({status:'completed',phase:'已完成',awaiting:undefined})
   if(j.external&&j.parentId){
    try{
     const parent=registry.job(j.parentId)
     if(parent.external&&parent.status==='revision'&&parent.revision?.received){
      parent.phase='已交回新版本 v'+j.version
      parent.revision.childId=j.id
      parent.updatedAt=Date.now()
      registry.save(parent.id,'job',parent)
     }
    }catch{}
   }
   return result
  }catch(e){
   if(registry.active(j))this.set({status:'failed',phase:'绘制失败',error:e.message.slice(0,600),awaiting:undefined})
   throw e
  }finally{this.server.close()}
 }
}
module.exports={Job,sleep,checkBatch}
