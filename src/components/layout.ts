import {computed,reactive} from 'vue'
import {Brush,ContactRound,FolderOpen,Landmark,FileText,Workflow,ListChecks,UserRound,Star,MessageCircle,BriefcaseBusiness,Sparkles} from 'lucide-vue-next'
import {store} from '../store'
import {clone,uid} from '../core/entities'
import type {InteractionMode} from '../types'
import {notify} from './ui'

export const icons={members:ContactRound,room:Landmark,files:FileText,folder:FolderOpen,brush:Brush,workflow:Workflow,tasks:ListChecks,actor:UserRound,star:Star,chat:MessageCircle,work:BriefcaseBusiness,magic:Sparkles}
export const labels={members:'成员',room:'场景',files:'文件',folder:'目录',brush:'画笔',workflow:'流程',tasks:'清单',actor:'身份',star:'星标',chat:'消息',work:'工作',magic:'灵感'}
export const zoneTitles={left:'会话列',center:'消息上方',right:'右侧栏',hidden:'隐藏'}
export type Zone=keyof typeof zoneTitles
export const zones=Object.keys(zoneTitles) as Zone[]
export const registry={
 members:{title:'群成员',icon:'members',mode:'any',zone:'right',height:360,min:112,max:620},
 workspace:{title:'工作区',icon:'folder',mode:'work',zone:'right',height:88,min:68,max:270},
 tasks:{title:'最近任务',icon:'tasks',mode:'any',zone:'right',height:170,min:60,max:480},
 workflow:{title:'工作流',icon:'workflow',mode:'work',zone:'right',height:130,min:64,max:420},
 files:{title:'会话资料',icon:'files',mode:'work',zone:'left',height:172,min:70,max:410},
 scene:{title:'当前场景',icon:'room',mode:'rp',zone:'center',height:82,min:56,max:260},
 identity:{title:'我的身份',icon:'actor',mode:'rp',zone:'right',height:106,min:62,max:220},
 canvas:{title:'群聊画布',icon:'brush',mode:'any',zone:'right',height:330,min:155,max:570},
} as const
export type ModuleId=keyof typeof registry
export const ids=Object.keys(registry) as ModuleId[]
export type Block={id:ModuleId;title:string;icon:keyof typeof icons;collapsed:boolean;height:number;linkedOnly?:boolean}
export type Layout={version:1;name:string;left:number;right:number;zones:Record<Zone,Block[]>}
export type Template='standard'|'minimal'|'role'|'creative'
const preset=(name:string,visible:ModuleId[],right=264,left=266,linkedOnly=false):Layout=>({
 version:1,name,left,right,zones:{
  left:[],center:[],
  right:visible.map(id=>id==='canvas'&&linkedOnly?{...block(id),linkedOnly:true}:block(id)),
  hidden:ids.filter(id=>!visible.includes(id)).map(block),
 }
})
export function block(id:ModuleId):Block{
 const {title,icon,height}=registry[id]
 return {id,title,icon,height,collapsed:false}
}
export const presets={
 standard:preset('标准工作台',['canvas','members','workspace','tasks','workflow'],264,266,true),
 minimal:preset('极简聊天',['members']),
 role:preset('轻量 RP',['scene','identity','members']),
 creative:preset('创作工作台',['canvas','members','files','tasks'],320,246),
}
export const defaultFor={work:'standard',chat:'minimal',rp:'role'} as const
type Preferences={defaults:Record<InteractionMode,string>;saved:Record<string,Layout>;rooms:Record<string,string>}
const storageKey='rt.workspaces.v1'
const cleanText=(s:unknown,fallback:string)=>typeof s==='string'&&s.trim()&&!/[<>\\/:\u0000-\u001f]/.test(s)?s.trim().slice(0,24):fallback
const integer=(n:unknown,min:number,max:number,base:number)=>typeof n==='number'&&Number.isFinite(n)?Math.round(Math.min(max,Math.max(min,n))):base
export function cleanLayout(input:Layout):Layout{
 if(!input||input.version!==1||!input.zones||!zones.every(z=>Array.isArray(input.zones[z])))throw new Error('无法识别布局文件。请导入圆桌导出的布局 JSON。')
 const next=preset(cleanText(input.name,'导入布局'),[])
 next.left=integer(input.left,214,384,266)
 next.right=integer(input.right,224,420,264)
 const seen=new Set<ModuleId>()
 for(const key of zones){
  next.zones[key]=[]
  for(const item of input.zones[key].slice(0,32)){
   if(!item||!ids.includes(item.id)||seen.has(item.id))continue
   const source=registry[item.id]
   seen.add(item.id)
   next.zones[key].push({id:item.id,title:cleanText(item.title,source.title),icon:Object.hasOwn(icons,item.icon)?item.icon:source.icon,
    height:integer(item.height,source.min,source.max,source.height),collapsed:item.collapsed===true,
    ...(item.id==='canvas'&&item.linkedOnly===true?{linkedOnly:true}:{})})
  }
 }
 if(!seen.size)throw new Error('没有受支持的内置模块。')
 for(const id of ids)if(!seen.has(id))next.zones.hidden.push(block(id))
 return next
}
function load():Preferences{
 const config:Preferences={defaults:{...defaultFor},saved:{},rooms:{}}
 try{
  const raw=JSON.parse(localStorage.getItem(storageKey)||'null') as Preferences
  if(!raw)return config
  for(const [id,item] of Object.entries(raw.saved||{}))if(/^custom-[\w-]+$/.test(id))config.saved[id]=cleanLayout(item)
  const known=(id:string)=>Object.hasOwn(presets,id)||Object.hasOwn(config.saved,id)
  for(const mode of Object.keys(defaultFor) as InteractionMode[])if(known(raw.defaults?.[mode]))config.defaults[mode]=raw.defaults[mode]
  for(const [k,v] of Object.entries(raw.rooms||{}))if(/^[\w-]+\.(work|chat|rp)$/.test(k)&&known(v))config.rooms[k]=v
 }catch{}
 return config
}
export const attributes=reactive(load())
export const allLayouts=computed<Record<string,Layout>>(()=>({...presets,...attributes.saved}))
export const keyFor=(id:string,m:InteractionMode)=>id+'.'+m
export const roomKey=computed(()=>keyFor(store.room.id,store.room.interaction))
export const layoutId=computed(()=>attributes.rooms[roomKey.value]||attributes.defaults[store.room.interaction])
export const layout=computed(()=>allLayouts.value[layoutId.value]||presets.standard)
export const applicable=(id:ModuleId,m:InteractionMode)=>registry[id].mode==='any'||registry[id].mode===m
export const folds=reactive(new Map<string,boolean>())
export function forgetLayout(id:string){
 for(const key of Object.keys(attributes.rooms))if(key.startsWith(id+'.'))delete attributes.rooms[key]
 for(const key of folds.keys())if(key.startsWith(id+'.'))folds.delete(key)
 try{localStorage.setItem(storageKey,JSON.stringify(attributes))}
 catch{notify('会话已删除，未能清除本机布局关联。',true)}
}
export const foldKey=(id:ModuleId)=>roomKey.value+'.'+layoutId.value+'.'+id
export function saveLayout(layout:Layout,originalId:string,mode:InteractionMode,local:boolean,copy:boolean){
 const config=clone(attributes),next=cleanLayout(layout)
 let id=originalId
 const changed=JSON.stringify(next)!==JSON.stringify(allLayouts.value[originalId])
 if(changed||copy){
  id='custom-'+uid()
  // A room-specific edit must never update the shared source preset.
  if(!copy&&Object.hasOwn(config.saved,originalId)){
   const uses=[...Object.values(config.rooms),...Object.values(config.defaults)].filter(k=>k===originalId).length
   if(uses<=1&&(local?config.rooms[keyFor(store.currentId,mode)]:config.defaults[mode])===originalId)id=originalId
  }
  if(id!==originalId&&next.name===allLayouts.value[originalId]?.name)next.name+=' · 自定'
  config.saved[id]=next
 }
 const current=keyFor(store.currentId,mode)
 if(local)config.rooms[current]=id
 else {delete config.rooms[current];config.defaults[mode]=id}
 localStorage.setItem(storageKey,JSON.stringify(config))
 Object.assign(attributes,config)
 for(const key of folds.keys())if(key.startsWith(current+'.'))folds.delete(key)
 notify('布局已保存')
}
export function clearRoomLayout(){
 const config=clone(attributes)
 delete config.rooms[roomKey.value]
 localStorage.setItem(storageKey,JSON.stringify(config))
 Object.assign(attributes,config)
}
