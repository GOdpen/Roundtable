import { reactive, ref } from 'vue'
import { bridge, type Attachment } from '../bridge'
import { notify } from '../components/ui'

export interface Asset {
  key:string; id:string; group:string; title:string; detail:string; rights:string
  source?:string; author?:string; target?:string; picture?:string
}
export interface Library {
  root:string; count:number; categories:string[]
  projects:{id:string;title:string;category:string}[]
}
export interface Opinion { kind:string; text:string; at:number; purpose:string }
export interface Receipt { path:string; id?:string; report:string; item:Attachment }
export type View='actual'|'fit'|'phone'
export interface Inspection { width:number; height:number; bytes:number; format:string; url:string }
export type Step='brief'|'research'|'ideas'|'review'|'deliver'
type Responses={
  info:Library; search:Asset[]; reference:Attachment|string|void; inspect:Inspection
  ideas:{a:string;b:string;recommend:string}; first:Opinion; review:Opinion
  stop:void; archive:Receipt; deliver:Receipt
}
export async function design<K extends keyof Responses>(op:K,payload?:unknown):Promise<Responses[K]> {
  return await bridge.design(op,payload) as Responses[K]
}
export const checkLabels=['文案与要求','全图','原尺寸局部','手机缩图','格式与实际导出']
export const shelf=ref<Library>({root:'',count:0,categories:[],projects:[]})
export const hits=ref<Asset[]>([])
export const pending=ref('')
export const issue=ref('')
export const step=ref<Step>('brief')
export const run=async(label:string,fn:()=>Promise<void>)=>{
  if(pending.value)return
  issue.value=''
  pending.value=label
  try{ await fn() }
  catch(err){ issue.value=String(err instanceof Error?err.message:err).replace(/^Error invoking remote method '[^']+':\s*(?:Error:\s*)?/,'') }
  finally{pending.value=''}
}
export const blankArt=()=>({
  file:null as Attachment|null,version:'',
  archive:null as {title:string;kind:string;receipt:Receipt}|null,
  deliveries:[] as {title:string;receipt:Receipt}[],
  opinions:[] as Opinion[],checks:[] as string[],final:false,receipt:null as Receipt|null,
})
export const blank=()=>({
  title:'',category:'商业海报',kind:'graphic',project:'',purpose:'',brief:'',required:'',
  mode:'海报',query:'',selected:[] as {id:string;title:string;source?:string;rights:string}[],notes:'',
  model:'',effort:'',direct:false,a:'',b:'',recommend:'',pick:'',fixed:'',feedback:'',
  art:blankArt(),prior:[] as ReturnType<typeof blankArt>[],archive:null as Receipt|null,
})
export const draft=reactive(blank())
// Use the captured object, not its path. Distinct review versions can use
// the same filename, and the active version can change while a request runs.
export function retained(art:ReturnType<typeof blankArt>){
  if(art===draft.art)return true
  if(!draft.prior.includes(art))draft.prior.unshift(art)
  notify('结果已归入「'+(art.version||art.file?.name||'原稿')+'」，可从过往审稿版本查看。')
  return false
}
export function archivedFor(art:ReturnType<typeof blankArt>){
  const entry=art.archive
  return entry?.title===draft.title&&entry.kind===draft.kind?entry.receipt:null
}
export const recordKey='rt.painting.design.1'
export const saved=ref(false)
try{
  const data=JSON.parse(localStorage.getItem(recordKey)||'null')
  if(data && Array.isArray(data.art?.opinions)&&Array.isArray(data.selected)&&Array.isArray(data.prior)){
    Object.assign(draft,data)
    saved.value=true
  }
}catch{}
export function save(){
  try{
    localStorage.setItem(recordKey,JSON.stringify(draft,(key,value)=>key==='url'?undefined:value))
    saved.value=true
    notify('本机简报已保存，只引用原件。')
  }catch{ notify('未能保存本机简报。',true) }
}
export function reset(){
  Object.assign(draft,blank())
  hits.value=[]
  issue.value=''
  step.value='brief'
  localStorage.removeItem(recordKey)
  saved.value=false
}
