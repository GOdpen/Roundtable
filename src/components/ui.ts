import { reactive, watch, nextTick, computed, ref } from 'vue'
import type { Mode, Scene, RunStatus } from '../types'
import { store } from '../store'
const retrying=ref(false)
export const connecting=computed(()=>retrying.value||store.connecting)
export const connected=computed(()=>!connecting.value&&store.online&&store.models.length>0)
export const chatReady=computed(()=>store.room.demo||connected.value)
export const allStopping=computed(()=>store.activeRuns.length>0&&store.activeRuns.every(r=>r.stopping))
export const connectionLabel=computed(()=>connecting.value?'连接中…':connected.value?'已连接':
 store.connection.requiresAuth&&store.connection.loggedIn===false?'需要登录':store.online?'未读取到模型':'未连接')
export async function reconnect(){
 if(connecting.value)return
 retrying.value=true
 try{await store.refresh()}finally{retrying.value=false}
}
export const sceneHistory=new Map<string,Scene>()
export const reading=new Map<string,{offset:number;following:boolean;pending:number;anchor?:string;delta?:number}>()
export const selection=new Map<string,{start:number;end:number;top:number}>()
export const workflowViews=new Map<string,{key:string;chosen:string;tab:'edit'|'runs';left:boolean;right:boolean;record:string}>()
export type Page = 'painting' | 'chat' | 'library' | 'files' | 'workflow' | 'connections' | 'settings'
type Modal = 'deleteCard'|'deleteRoom'|'layout'|'scene'|'identity'|'switcher'| '' | 'room' | 'invite' | 'member' | 'temporary' | 'settings' | 'editor' | 'approval' | 'attachment' | 'addTo'
export const ui = reactive({
  page:'chat' as Page,flowTo:'', studioPersonId:'',
  modal:'' as Modal, selected:'', modalKey:0, source:'', inviteDirect:false,
  right:'closed' as 'members'|'search'|'runs'|'closed', search:'', focusId:'',
  insert:'', insertKey:0, insertKind:'mention' as 'mention'|'text', insertRoom:'', jumpId:'', jumpKey:0, toast:'', toastError:false,
  logo: localStorage.getItem('rt.logo')||'',
  theme: localStorage.getItem('rt.theme') || 'iris',
  font: Number(localStorage.getItem('rt.font')) || 15,
  key: localStorage.getItem('rt.key') || 'enter',
})
const panes=new Map<string,{right:typeof ui.right;search:string}>()
export function forgetRoom(id:string){
 for(const map of [selection,reading,workflowViews,sceneHistory,panes]){
  for(const key of map.keys())if(key===id||key.startsWith(id+'.'))map.delete(key)
 }
 ui.jumpId='';ui.flowTo=''
}
watch(()=>store.currentId+'.'+store.room.interaction,(next,last)=>{
 panes.set(last,{right:ui.right,search:ui.search})
 const remembered=panes.get(next)
 ui.right=remembered?.right||'closed'
 ui.search=remembered?.search||''
},{flush:'sync'})
for (const key of ['theme','font','key'] as const) watch(()=>ui[key], v=>localStorage.setItem('rt.'+key, String(v)))
export function dialog(kind:Modal,id='',source=''){
  ui.modal=kind; ui.selected=id; ui.source=source; ui.modalKey++
}
export function close(){ dialog('') }
let timer = 0
export function notify(message:string, error=false) {
  ui.toast=message;ui.toastError=error
  clearTimeout(timer);timer=window.setTimeout(()=>{ ui.toast='' },error?7000:2500)
}
export async function attempt<T>(action:()=>T|Promise<T>) {
  try { return await action() }
  catch(e) { notify(e instanceof Error ? e.message : String(e), true) }
}
export function openRoom(id:string) {
  store.openRoom(id)
  ui.page='chat'
}
export function jump(id:string, roomId?:string) {
  if(roomId && (store.currentId!==roomId || ui.page!=='chat'))openRoom(roomId)
  void nextTick(()=>{ui.jumpId=id;ui.jumpKey++})
}
function queueInsert(text:string,kind:'mention'|'text'){
 if(!text||store.room.blank)return
 ui.insertRoom=store.currentId+'.'+store.room.interaction
 ui.insertKind=kind;ui.insert=text;ui.insertKey++
}
export function mention(name:string){queueInsert('@'+name+' ','mention')}
export function reedit(text:string){
 if(!text||store.room.archived||store.room.blank)return
 if(store.room.draft&&!confirm('已有草稿。把原消息插入当前光标处？现有文字和历史消息都会保留。'))return
 queueInsert(text,'text')
}
export function label(id:string){ return id==='me'?'我':id==='system'?'系统':store.member(id)?.name||store.person(id)?.name || '已移除人物' }
export function clock(value:number){
  return new Date(value).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false})
}
export function date(value:number,short=false){
  const day=new Date(value),now=new Date(),yesterday=new Date()
  yesterday.setDate(now.getDate()-1)
  if(day.toDateString()===now.toDateString())return short?clock(value):'今天'
  if(day.toDateString()===yesterday.toDateString())return '昨天'
  return (day.getFullYear()===now.getFullYear()?'':day.getFullYear()+'/')+(day.getMonth()+1)+'/'+day.getDate()
}
export function fileSize(n:number){return n<1024?n+' B':n<1048576?(n/1024).toFixed(1)+' KB':(n/1048576).toFixed(1)+' MB'}
export const modes: Record<Mode,string>={mention:'点名',free:'自由讨论',all:'全员回答',relay:'接力'}
export const statuses: Record<RunStatus,string>={queued:'排队中',running:'执行中',approval:'等待审批',completed:'已完成',stopped:'已停止',failed:'失败',interrupted:'已中断'}
export const efforts:Record<string,string>={minimal:'极低',low:'低',medium:'中',high:'高',xhigh:'极高',none:'关闭',max:'最高'}
export function modelName(id:string){if(id==='local-demo')return '本地模拟';return store.models.find(m=>m.id===id)?.name || id || '默认模型'}
export function effortName(id:string){return efforts[id]||id||'自动'}
export function readImage(event:Event, use:(url:string)=>void){
 const input=event.target as HTMLInputElement,file=input.files?.[0]
 input.value=''
 if(!file)return
 if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>2*1024*1024){notify('请选择不超过 2 MB 的 PNG、JPEG 或 WebP 图片。',true);return}
 const reader=new FileReader()
 reader.onerror=()=>notify('图片读取失败',true)
 reader.onload=()=>{if(typeof reader.result==='string')use(reader.result)}
 reader.readAsDataURL(file)
}
