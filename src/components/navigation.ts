import {computed,shallowRef,watch} from 'vue'
import {Brush,MessagesSquare,ContactRound,FolderClosed,Workflow,Cable,Settings2,BriefcaseBusiness,Coffee,Drama} from 'lucide-vue-next'
import type {InteractionMode,Run} from '../types'
import {modeOf} from '../core/interaction'
import {active} from '../core/entities'
import {store} from '../store'
import {ui,jump,dialog,openRoom,type Page} from './ui'
import type {Recipe} from '../workflow/graph'
import {useInkJobs} from '../painting/jobs'

export const modeIcon={work:BriefcaseBusiness,chat:Coffee,rp:Drama}
export const primary = [
  {id:'chat',label:'消息',icon:MessagesSquare},
  {id:'library',label:'人物',icon:ContactRound},
  {id:'painting',label:'创作画室',icon:Brush},

  {id:'files',label:'文件',icon:FolderClosed},
  {id:'workflow',label:'工作流',icon:Workflow},
] as const
export const bottom = [{id:'connections',label:'AI 连接',icon:Cable},{id:'settings',label:'设置',icon:Settings2}] as const
export function go(page:Page){
 if(page==='workflow')store.switchMode('work')
 ui.page=page
}
export function changeMode(mode:InteractionMode){
 store.switchMode(mode)
 ui.page='chat'
}
type Location={room:string;mode:InteractionMode;page:Page}
const position=():Location=>({room:store.currentId,mode:store.room.interaction,page:ui.page})
export const recent=shallowRef<Location[]>([])
watch(position,(next,prev)=>{
 if(!store.ready||next.room===prev.room&&next.mode===prev.mode&&next.page===prev.page)return
 recent.value=[prev,...recent.value.filter(p=>p.room!==prev.room||p.mode!==prev.mode||p.page!==prev.page)]
  .filter(p=>store.rooms.some(r=>r.id===p.room)).slice(0,12)
},{flush:'post'})
export function back(pos=recent.value[0]){
 if(!pos)return
 openRoom(pos.room)
 store.switchMode(pos.mode)
 go(pos.page)
}
function flowFor(run:Run){
 const room=store.rooms.find(r=>r.id===run.roomId)
 return (room?.workflows as Recipe[]|undefined)?.find(f=>f.records?.some(t=>Object.values(t.results||{}).some(result=>result.runId===run.id)))
}
export function showRun(run:Run){
 if(!store.rooms.some(r=>r.id===run.roomId))return
 const owner=run.workflow&&flowFor(run)
 if(owner){showFlow(run.roomId,owner.id);return}
 openRoom(run.roomId)
 store.switchMode(modeOf(run.interaction))
 ui.right='runs'
 const target=run.requestMessageId||run.messageId
 if(target&&store.messages.some(m=>m.id===target))jump(target)
 if(run.status==='approval')dialog('approval',run.id)
}
export function showFlow(roomId:string,id:string){
 openRoom(roomId)
 ui.flowTo=id
 go('workflow')
}
export const drawings=computed(()=>useInkJobs().jobs.filter(job=>job.mode==='live'&&!job.external&&!job.legacy&&
 job.status==='running'&&job.roomId&&job.interaction&&job.artistId&&store.member(job.artistId,job.roomId,job.interaction)))
export function showDrawing(id:string){
 const job=drawings.value.find(j=>j.id===id)
 if(!job)return
 openRoom(job.roomId!)
 store.switchMode(job.interaction!)
 useInkJobs().openJob(id)
 go('painting')
}
export const badges=computed(()=>{
 const map=new Map<string,{label:string;level:number;open:()=>void}>()
 function put(id:string,label:string,level:number,open:()=>void){
  if(id&&level>(map.get(id)?.level||0))map.set(id,{label,level,open})
 }
 for(const run of store.activeRuns){
  const open=()=>showRun(run)
  if(run.stopping)put(run.personId,'停止中',4,open)
  else if(run.status==='approval')put(run.personId,'待审批',5,open)
  else if(run.status==='running')put(run.personId,'工作中',3,open)
  else if(run.status==='queued')put(run.personId,'排队中',1,open)
 }
 if(store.room.interaction==='work')for(const f of store.room.workflows as Recipe[]){
  const t=f.records?.[0]
  if(!t||t.demo||!['running','approval','paused'].includes(t.state))continue
  for(const n of f.nodes){
   const result=t.results[n.id]
   if(!result||!n.data.personId)continue
   const open=()=>showFlow(store.currentId,f.id)
   if(result.status==='approval')put(n.data.personId,'待审批',5,open)
   if(result.status==='active'&&!result.runId)put(n.data.personId,'排队中',1,open)
  }
 }
 for(const job of drawings.value)if(job.roomId===store.currentId&&job.interaction===store.room.interaction)
   put(job.artistId!,'绘制中',2,()=>showDrawing(job.id))
 return map
})
export const jobs=computed(()=>{
 const runs=store.tasks.filter(run=>active(run)&&(!run.workflow||!flowFor(run)))
 const flows=store.rooms.flatMap(r=>(r.workflows as Recipe[]).flatMap(f=>{
  const t=f.records?.[0]
  if(!t||!['running','approval','paused'].includes(t.state))return []
  const waiting=Object.values(t.results||{}).some(value=>value.status==='approval'||value.runId&&store.getRun(value.runId)?.status==='approval')
  if(!waiting&&runs.some(run=>run.roomId===r.id&&Object.values(t.results||{}).some(value=>value.runId===run.id)))return []
  return [{roomId:r.id,mode:'work' as const,waiting,open:()=>showFlow(r.id,f.id)}]
 }))
 const painting=drawings.value.map(job=>({roomId:job.roomId!,mode:job.interaction!,waiting:false,open:()=>showDrawing(job.id)}))
 return [...runs.map(run=>({roomId:run.roomId,mode:modeOf(run.interaction),waiting:run.status==='approval',open:()=>showRun(run)})),...flows,...painting]
})
export const pending=computed(()=>jobs.value.filter(job=>job.waiting))
export const otherJobs=computed(()=>jobs.value.filter(job=>job.roomId!==store.currentId||job.mode!==store.room.interaction))
