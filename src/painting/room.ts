import {computed,ref,reactive,watch,shallowRef} from 'vue'
import {bridge,type Attachment,type InkJob} from '../bridge'
import type {ArtWork,ArtMark,ArtRequest,ArtSummary,ArtSave,ArtAction,ArtReference} from '../artContract'
import {store,onArtClose} from '../store'
import {notify} from '../components/ui'
import {messageLabel} from '../core/context'
import {profile,modeOf} from '../core/interaction'
import {useInkJobs,active,readable} from './jobs'
import {paper,preview,region,install,refreshPapers,busy,target,perform} from './atelier'
import type {InkStage} from '../inkContract'

export const studio=useInkJobs()
export const externalDrafts=reactive(new Map<string,string>())
const uuid=()=>crypto.randomUUID()
const key='rt.art.last'
export const works=ref<ArtSummary[]>([])
export const oldJob=ref('')
export const opening=ref(false)
export const pane=ref<''|'details'|'library'|'vision'|'avatar'|'return'|'new'>('')
export const service=ref('正在检查本机图像工具…')
export const reading=ref(false)
export const work=shallowRef<ArtWork>()
export const resultId=ref('')
const imageKey=(id:string)=>'rt.art.choice.'+id
export function chooseImage(id:string){
 resultId.value=id
 try{if(id)localStorage.setItem(imageKey(desk.value.id),id);else localStorage.removeItem(imageKey(desk.value.id))}catch{}
}
const blank=()=>({
 id:uuid() as string,name:'未命名作品',roomId:'',avatarTargetId:'',artistId:'',tool:'stroke' as 'stroke'|'image',
 draft:'',brief:'',briefCandidate:'',candidates:[] as ArtReference[],references:[] as ArtReference[],marks:[] as ArtMark[],markRevision:undefined as number|undefined,markJobId:'',
 undo:[] as ArtMark[][],picture:false,strict:false,strokesOnly:false,custom:false,stages:[] as InkStage[],
 width:1024,height:1024,color:'#ffffff',pending:false,holding:false,problem:'',sentMarks:0,markNo:0,
 frozen:'',frozenRev:0,frozenJob:'',changed:false,dirty:false,unconfirmed:false,importJob:''
})
export const desk=ref(blank())
export const asArtist=(id:string)=>{const p=store.person(id);return p?profile(p,'work'):undefined}
export const subject=computed(()=>asArtist(desk.value.avatarTargetId))
export const artist=computed(()=>asArtist(desk.value.artistId))
export const job=computed(()=>studio.jobs.find(j=>j.id===(oldJob.value||work.value?.jobId)))
export const current=computed(()=>work.value?.requests.find(r=>r.requestId===work.value?.activeRequestId))
export const painting=computed(()=>!!current.value?.jobId&&['draw','continue'].includes(current.value.action))
export const paused=computed(()=>current.value?current.value.status==='paused':!!oldJob.value&&job.value?.status==='paused')
export const unknown=computed(()=>work.value?.requests.find(r=>r.status==='unknown'))
export const sending=computed(()=>desk.value.pending||desk.value.holding||opening.value||!!busy.value)
export const live=computed(()=>!!current.value||!!job.value&&active(job.value))
export const writable=computed(()=>!oldJob.value&&!preview.value&&!reading.value)
export const lastImage=computed(()=>resultId.value||work.value?.latestJobId||work.value?.baseJobId||'')
export const viewId=computed(()=>oldJob.value||(desk.value.tool==='image'?lastImage.value:job.value?.engine!=='sunburst'&&job.value?.documentId===paper.value?.id?job.value?.id||'':''))
export const shown=computed(()=>studio.jobs.find(j=>j.id===viewId.value))
export const revision=computed(()=>desk.value.tool==='image'?work.value?.revision||0:Math.max(paper.value?.revision||0,shown.value?.documentRevision||0))
export const outdated=computed(()=>!!desk.value.marks.length&&(desk.value.markRevision!==revision.value||desk.value.tool==='image'&&desk.value.markJobId!==lastImage.value))
// Only clean, versioned originals may leave the canvas. A layer edit can be
// newer than its last job, so a document never falls back to the job poster.
export const output=computed(()=>{
 if(opening.value||reading.value||preview.value||outdated.value||desk.value.pending||desk.value.holding||unknown.value)return
 if(oldJob.value||desk.value.tool==='image'){
  const j=shown.value
  if(live.value||j?.status!=='completed'||j.mode!=='live')return
  return {key:'job/'+j.id,label:desk.value.name,jobId:j.id,doc:undefined}
 }
 const d=paper.value
 if(!d||live.value||d.revision!==revision.value||(!d.count&&!d.background))return
 return {key:d.id+'/'+d.revision,label:desk.value.name+' · v'+d.revision,doc:target(d),jobId:undefined}
})
export const exportPaused=computed(()=>{
 const d=paper.value,j=job.value,s=desk.value
 return !!(d&&j&&!oldJob.value&&s.tool==='stroke'&&paused.value&&!unknown.value&&!sending.value&&!preview.value&&!reading.value&&!outdated.value&&
  painting.value&&current.value?.jobId===j.id&&j.status==='paused'&&j.documentId===d.id&&j.documentRevision===d.revision&&
  (d.count||d.background)&&(!s.frozen||s.markRevision===d.revision))
})
export async function originalFile(){
 const original=output.value,s=desk.value
 if(!original)throw Error('当前没有可用的干净原稿。')
 const file=original.doc?await bridge.inkStudio('attachment',original.doc):await bridge.inkAttachment(original.jobId!)
 if(s!==desk.value||output.value?.key!==original.key)throw Error('画布作品已更新，请重新确认。')
 return file
}
export function exportClean(){
 const original=output.value,doc=exportPaused.value?target():original?.doc
 if(!doc&&!original?.jobId||busy.value)return
 return perform('导出干净原图',async()=>{
  const ok=doc?await bridge.inkStudio('export',{...doc,format:'png'}):await bridge.inkExport(original!.jobId!)
  if(ok)notify('已导出干净原稿。')
 })
}
export const labels:Record<ArtRequest['status'],string>={waiting:'正在准备',submitted:'已提交',running:'等待画师回复',paused:'已暂停',completed:'已完成',failed:'失败',cancelled:'已停止',unknown:'结果待确认',stale:'版本已变化'}
export const status=computed(()=>desk.value.holding?'正在暂停':oldJob.value?job.value?.phase:unknown.value?'结果待确认':
 paused.value?'已暂停':job.value&&active(job.value)&&current.value?.jobId===job.value.id?job.value.phase:current.value?labels[current.value.status]:desk.value.pending?'正在处理':'')
const changes=new Map<string,Promise<unknown>>()
let token=0,subscribed=false,timer:number,shownEntrance=0
const snapshot=<T>(o:T):T=>JSON.parse(JSON.stringify(o))
function remember(id:string){try{localStorage.setItem(key,id)}catch{}}
export async function reload(){
 await studio.refresh()
 await Promise.all([bridge.art('list',{}).then(rows=>{works.value=rows}),refreshPapers().catch(()=>{}),checkService()])
}
export async function checkService(){
 try{const v=await bridge.studioAvailability();service.value=v.sunburst?'':v.reason||'本机服务不可用'}catch(e){service.value=readable(e)}
}
function ingest(v:ArtWork){
 const {requests,brief,references,marks,draft,handover,...summary}=v
 const before=works.value.find(w=>w.workId===v.workId)
 if(before&&before.seq>v.seq)return
 works.value=[summary,...works.value.filter(w=>w.workId!==v.workId)].sort((a,b)=>b.updatedAt-a.updatedAt)
 const s=desk.value
 if(s.id!==v.workId||work.value&&work.value.seq>v.seq)return
 const prior=work.value
 work.value=v
 const waiting=sentDraft.get(s.id)
 if(waiting){
  const req=v.requests.find(r=>r.requestId===waiting.id)
  if(req&&(req.status==='completed'||req.submittedAt&&req.tool==='stroke'&&req.action!=='talk')){
   sentDraft.delete(s.id)
   if(s.draft===waiting.text){s.draft='';s.picture=false;queueSave(s)}
  }
 }
 if(v.jobId&&v.jobId!==prior?.jobId){
  void studio.refresh()
  if(v.roomId&&store.rooms.some(r=>r.id===v.roomId&&r.interaction==='work'&&!r.archived&&!r.blank)&&!studio.jobForRoom(v.roomId)?.external)
    studio.pin(v.roomId,v.jobId,'work')
 }
 if(v.tool==='stroke'&&v.documentId&&v.revision>Number(paper.value?.revision||0)&&(!live.value||paused.value))void syncPaper().catch(e=>logError(s,e))
 if(!s.sentMarks&&!s.changed&&!v.marks.length&&s.marks.length&&prior?.marks.length){
  s.marks=[];s.undo=[];s.markRevision=undefined;s.markJobId='';s.frozen=''
 }
 if(s.sentMarks&&v.requests.some(r=>r.requestId===sentRequest.get(s.id)&&r.marked)){
  const n=s.sentMarks;s.sentMarks=0
  if(n===s.markNo||n===-1&&!s.markNo){
   s.marks=[];s.undo=[];s.markRevision=undefined;s.markJobId='';s.frozen=''
  }else{
   const previous=sentLines.get(s.id)||[]
   s.marks=s.marks.filter(m=>!previous.includes(m))
   s.undo=[]
  }
  sentLines.delete(s.id)
  if(s.marks.length){s.changed=true;queueSave(s)}
 }
 if(v.latestJobId&&v.latestJobId!==prior?.latestJobId&&!s.marks.length&&!s.frozen)chooseImage('')
}
const sentDraft=new Map<string,{id:string;text:string}>()
const sentRequest=new Map<string,string>(),sentLines=new Map<string,ArtMark[]>()
export async function syncPaper(){
 const id=work.value?.documentId
 if(!id)return
 const doc=await bridge.inkStudio('open',{id})
 if(id===work.value?.documentId&&(!paper.value||doc.id!==paper.value.id||doc.revision>paper.value.revision))install(doc)
}
watch(()=>job.value?.status,(now,last)=>{
 if(last&&now&&!oldJob.value&&!['running','starting'].includes(now))void syncPaper().catch(e=>notify(readable(e),true))
})
function serialize(id:string,op:()=>Promise<ArtWork>){
 const prev=changes.get(id)||Promise.resolve()
 const next=prev.catch(()=>{}).then(op)
 changes.set(id,next)
 return next.finally(()=>{if(changes.get(id)===next)changes.delete(id)})
}
type Desk=typeof desk.value
function logError(s:Desk,e:unknown){s.problem=readable(e);if(desk.value===s)notify(s.problem,true)}
export async function save(s=desk.value,confirmReplacement=false,transfer?:{artistId:string;handover:string}){
 if(s!==desk.value||oldJob.value)throw Error('作品已切换。')
 clearTimeout(timer)
 const patch:ArtSave={workId:s.id,name:s.name.trim()||'未命名作品',artistId:s.artistId,tool:s.tool,roomId:s.roomId,
  avatarTargetId:s.avatarTargetId,draft:s.draft,brief:s.brief,references:snapshot(s.references),confirmReplacement}
 if(paper.value&&(!work.value?.documentId||work.value.documentId===paper.value.id)&&(!work.value||work.value.workId===s.id)){
  patch.documentId=paper.value.id;patch.revision=paper.value.revision
 }
 if(s.importJob&&!work.value)patch.baseJobId=s.importJob
 if(transfer)Object.assign(patch,transfer)
 if(s.changed){
  patch.marks=snapshot(s.marks);patch.markRevision=s.markRevision;patch.markJobId=s.markJobId
 }
 const markNo=s.markNo
 s.dirty=false
 return serialize(s.id,async()=>{
  try{
   const v=await bridge.art('save',patch)
   if(s.markNo===markNo)s.changed=false
   if(!s.dirty){s.problem='';s.references=v.references}
   ingest(v);if(s===desk.value)remember(v.workId)
   return v
  }catch(e){s.dirty=true;throw e}
 })
}
function queueSave(s:Desk){
 if(s!==desk.value||oldJob.value)return
 s.dirty=true
 clearTimeout(timer)
 timer=window.setTimeout(()=>void save(s).catch(e=>logError(s,e)),320)
}
export function touch(){queueSave(desk.value)}
export async function flushArt(){
 clearTimeout(timer)
 const s=desk.value
 if(s.dirty&&!oldJob.value)await save(s)
 await Promise.all([...changes.values()])
}
export function leave(){
 const s=desk.value
 if(s.dirty&&!oldJob.value)void save(s).catch(e=>logError(s,e))
}
function reset(){
 leave()
 ++token
 desk.value=blank()
 oldJob.value='';work.value=undefined
 paper.value=undefined;preview.value=undefined;region.value=undefined;resultId.value=''
 pane.value='';reading.value=false;studio.design=false;studio.workshop=true;opening.value=false
}
export function newArt(roomId='',targetId='',source?:{id:string;version:number}){
 reset()
 const s=desk.value
 const p=asArtist(targetId)
 if(targetId)s.avatarTargetId=targetId
 if(p){
  s.name=p.name+' · 头像'
  s.brief='为目标人物设计方形头像，主体居中，适配圆形裁切。'
 }
 const r=store.rooms.find(v=>v.id===roomId&&!v.blank&&!v.archived)
 if(r){
  s.roomId=r.id;s.name=r.name+' · 画作'
  if(source){
   const m=store.quotedMessage(source.id,r.id,source.version)
   if(!m||m.version!==source.version||m.status!=='completed'||modeOf(m.interaction)!==r.interaction){
    notify('原消息或所选版本已变化，没有带入内容。',true);return
   }
   s.draft=m.text.slice(0,6000)
   if(r.interaction==='work'){
    const q=m.quoteId?store.quotedMessage(m.quoteId,r.id,m.quoteVersion):undefined
    const rows=q&&modeOf(q.interaction)==='work'&&(m.quoteVersion==null||q.version===m.quoteVersion)?[m,q]:[m]
    const pics=dedup(rows.flatMap(row=>row.attachments.filter(f=>f.isImage).map(f=>({...f,messageId:row.id,version:row.version}))))
    s.references=pics.slice(0,4);s.candidates=pics.slice(4)
   }
   if(m.text.length>6000||s.candidates.length)notify('已放入前 6000 字和最多四张图片。请核对草稿及可选参考。')
   remember('');touch()
   return
  }
  // The room-level shortcut has no specific source. Never auto-attach chat files or text.
  const messages=store.history.filter(m=>m.roomId===r.id&&m.personId==='me'&&modeOf(m.interaction)===r.interaction&&m.status==='completed')
  const start=messages.reduce((at,m,i)=>/重来|重新设计|不要之前|推翻|另起|换个方案|作废|从头|全新|重新画/.test(m.text)?i:at,0)
  const selected=messages.slice(start).filter(m=>/绘制|画一|画个|海报|插图|配色|设计|线稿|构图|头像|色调|笔触|风格|图案|光线|肖像|封面|参考图|改图|生图|出图|logo|image/i.test(m.text)||m.quoteId&&/参考|这个|这张|这幅/.test(m.text)).slice(-5)
  s.briefCandidate=selected.map(m=>messageLabel(m,new Map())+' '+m.text.slice(0,900)).join('\n').slice(-3900)
  if(r.interaction==='work')s.candidates=dedup(selected.flatMap(m=>{
   const q=m.quoteId?store.quotedMessage(m.quoteId,r.id,m.quoteVersion):undefined
   const rows=q&&modeOf(q.interaction)==='work'&&(m.quoteVersion==null||m.quoteVersion===q.version)?[m,q]:[m]
   return rows.flatMap(row=>row.attachments.filter(f=>f.isImage).map(f=>({...f,messageId:row.id,version:row.version})))
  })).slice(-8)
 }
 remember('')
}
function dedup(files:ArtReference[]){return [...new Map(files.map(f=>[f.path.toLowerCase(),f])).values()]}
export async function addFiles(files:Attachment[],replace?:string){
 const s=desk.value
 if(live.value&&!paused.value||unknown.value)throw Error('请在当前请求结束或暂停后再更换参考图。')
 const valid=files.filter(f=>f.isImage)
 if(!valid.length){if(files.length)notify('请选择图片，工程文件请在作品库中导入。',true);return}
 const next=dedup([...s.references.filter(f=>f.path!==replace),...valid])
 if(next.length>4)throw Error('每次最多引用四张图片。')
 if(replace&&valid.length!==1)throw Error('请仅选择一张替换图片。')
 if(replace&&!confirm('确认使用重新选择的原件？后续请求会使用新内容。'))return
 const before=s.references
 s.references=next
 try{await save(s,!!replace)}catch(e){s.references=before;throw e}
}
export async function openWork(id:string){
 if(!id)return
 reset();const stamp=token
 opening.value=true
 try{
  await changes.get(id)
  let v=await bridge.art('open',{workId:id})
  if(stamp!==token)return
  if(works.value.some(w=>w.workId===id&&w.seq>v.seq))v=await bridge.art('open',{workId:id})
  if(stamp!==token)return
  const s=desk.value
  Object.assign(s,{id,name:v.name,roomId:v.roomId||'',avatarTargetId:v.avatarTargetId||'',artistId:v.artistId,tool:v.tool,draft:v.draft||'',brief:v.brief||'',references:v.references,marks:v.marks,markRevision:v.markRevision,markJobId:v.markJobId||''})
  work.value=v
  const chosen=localStorage.getItem(imageKey(id))
  if(v.markJobId)resultId.value=v.markJobId
  else if(chosen&&(v.baseJobId===chosen||v.requests.some(r=>r.tool==='image'&&r.jobId===chosen&&r.status==='completed')))resultId.value=chosen
  remember(id)
  if(v.documentId)await syncPaper()
 }finally{if(stamp===token)opening.value=false}
}
export async function enter(avatar=''){
 if(!subscribed){bridge.onArtEvent(ingest);onArtClose(flushArt);subscribed=true}
 const arrival=studio.entrance,stamp=token
 const dest=studio.selectedId,creating=studio.creating,room=studio.room,source=studio.fromMessage
 await reload()
 if(stamp!==token||arrival!==studio.entrance)return
 if(avatar){newArt('',avatar);shownEntrance=arrival;return}
 if(arrival!==shownEntrance){
  shownEntrance=arrival
  if(creating)return newArt(room,'',source)
  const item=studio.jobs.find(j=>j.id===dest)
  if(item)return goJob(item)
 }
 if(!work.value&&!oldJob.value&&!desk.value.dirty&&!desk.value.avatarTargetId&&!desk.value.roomId){
  const last=localStorage.getItem(key)
  if(last&&works.value.some(w=>w.workId===last))await openWork(last)
 }
}
export async function goJob(item:InkJob){
 const found=works.value.find(v=>v.workId===item.workId||v.jobId===item.id||v.latestJobId===item.id)
 if(found&&item.mode!=='replay'){
  const opening=openWork(found.workId),stamp=token
  await opening
  if(stamp===token&&desk.value.id===found.workId&&item.engine==='sunburst'&&item.status==='completed'&&!desk.value.marks.length&&desk.value.tool==='image')chooseImage(item.id)
  return
 }
 reset();oldJob.value=item.id
 const s=desk.value
 s.name=item.name;s.artistId=item.artistId||'';s.tool=item.engine==='sunburst'?'image':'stroke'
 s.roomId=studio.ownerOf(item.id)
}
export async function useDocument(){
 const doc=paper.value
 if(!doc)return
 const found=works.value.find(v=>v.documentId===doc.id)
 if(found)return openWork(found.workId)
 reset();install(doc)
 Object.assign(desk.value,{id:doc.id,name:doc.name})
}
export async function makeDocument(){
 const s=desk.value
 if(paper.value||s.pending)return
 s.pending=true
 try{
 const doc=await bridge.inkStudio('create',{name:s.name,width:s.width,height:s.height,paperColor:s.color})
 if(s!==desk.value)return
 if(!work.value&&!changes.has(s.id)&&!s.dirty)s.id=doc.id
 install(doc)
 await save(s)
 }finally{s.pending=false}
}
export function hold(marking=false){
 const s=desk.value
 if(!painting.value||s.holding||!work.value||paused.value||s.tool!=='stroke'||!live.value)return
 s.holding=true
 void bridge.art('hold',{workId:s.id,marking}).then(ingest).catch(e=>logError(s,e)).finally(()=>{s.holding=false})
}
export function first(image:string,rev:number){
 const s=desk.value
 if(!s.marks.length){
  s.frozen=image;s.markRevision=rev;s.markJobId=s.tool==='image'?lastImage.value:''
 }
 hold(true)
}
export function mark(lines:ArtMark[],undo=false){
 const s=desk.value
 if(!undo)s.undo=[...s.undo.slice(-24),s.marks]
 s.marks=lines;s.changed=true;s.markNo++;s.frozenRev=s.markRevision??s.frozenRev;s.frozenJob=s.markJobId||s.frozenJob
 if(!lines.length){s.frozen='';s.markRevision=undefined;s.markJobId=''}
 else if(s.markRevision==null){s.markRevision=s.frozenRev;s.markJobId=s.frozenJob}
 void save(s).catch(e=>logError(s,e))
}
export function undo(){
 const lines=desk.value.undo.pop()
 if(lines)mark(lines,true)
}
export async function changeArtist(id:string,handover:string){
 const s=desk.value
 if(live.value||unknown.value||sending.value||!asArtist(id))throw Error('请确认画师仍然可用，并先结束原作业。')
 s.pending=true
 try{
  const v=await save(s,false,{artistId:id,handover})
  if(s!==desk.value||v.artistId!==id)throw Error('作品或画师已变化，请重新核对。')
  s.artistId=id
 }finally{s.pending=false}
}
export const verified=ref('')
export async function act(op:'stop'|'recover'|'rebuild',requestId:string,handover?:string){
 const s=desk.value
 if(s.pending||!requestId)return
 if(op==='rebuild'&&(handover===undefined||unknown.value||live.value))throw Error('请先核对原任务和交接内容。')
 s.pending=true
 try{
  const acknowledge=op==='recover'&&verified.value===requestId
  if(acknowledge&&!confirm('我已自行核实远端结果和额度。结束本次待确认？不会重发。'))return
  const task={workId:s.id,requestId}
  const w=op==='rebuild'?await bridge.art('rebuild',{...task,handover}):
    op==='recover'?await bridge.art('recover',{...task,acknowledge}):await bridge.art('stop',task)
  ingest(w)
  if(s!==desk.value)return
  if(op!=='rebuild')await studio.refresh()
  if(s===desk.value&&op==='recover')verified.value=w.requests.some(r=>r.requestId===requestId&&r.status==='unknown')?requestId:''
 }
 finally{s.pending=false}
}
export async function send(action:ArtAction){
 const s=desk.value
 if(sending.value||!writable.value||unknown.value||live.value&&!paused.value)return
 if(!artist.value)throw Error('请先选择画师。')
 if(action==='draw'&&s.custom&&(!s.stages.length||s.stages.reduce((n,t)=>n+t.batches,0)>4||
  s.stages.some(t=>!t.name.trim()||!paper.value?.layers.some(l=>l.id===t.layerId&&l.visible&&!l.locked&&l.opacity>0))))
   throw Error('请在「详情 → 阶段」中核对画师、可写图层和批次。')
 if(outdated.value)throw Error('批注对应的画面已变化，请先核对并重新标注。')
 if(action==='talk'&&!s.draft.trim()&&!s.marks.length)throw Error('请先写下想法。')
 if(action==='draw'&&!paper.value){await makeDocument();if(s!==desk.value||!paper.value)return}
 s.pending=true;s.problem=''
 const original=s.draft,text=original,requestId=uuid()
 try{
  const v=await save(s)
  if(s!==desk.value)return
  if(outdated.value||s.marks.length&&s.markRevision!==v.revision)throw Error('画稿已经变化，请重新核对批注。')
  if(s.marks.length){
   sentRequest.set(s.id,requestId);sentLines.set(s.id,[...s.marks]);s.sentMarks=s.markNo||-1
  }
  sentDraft.set(s.id,{id:requestId,text:original})
  const response=await bridge.art('send',{workId:s.id,requestId,action,text,revision:v.revision,feedbackVersion:v.feedbackVersion,
    baseJobId:s.tool==='image'?lastImage.value||undefined:undefined,
    includePicture:s.picture||!!s.marks.length,region:region.value?{...region.value}:undefined,strictRegion:s.strict&&!!region.value,
    stages:s.custom&&action==='draw'?snapshot(s.stages):undefined,strokesOnly:s.strokesOnly})
  ingest(response)

 }catch(e){s.problem=readable(e);throw e}
 finally{s.pending=false}
}
