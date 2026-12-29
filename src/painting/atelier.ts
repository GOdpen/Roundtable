import {computed,reactive,ref,shallowRef} from 'vue'
import {bridge,type InkRegion} from '../bridge'
import type {InkEdit,InkDocument,InkDocumentInfo,InkMedium,InkSettings,InkLayer,InkPoint,InkStroke,InkTarget} from '../inkContract'
import {notify} from '../components/ui'
import {media,readable} from './jobs'

export const papers=ref<InkDocumentInfo[]>([])
export const paper=shallowRef<InkDocument>()
export const currentId=ref('')
export const layer=computed(()=>paper.value?.layers.find(x=>x.id===currentId.value))
export const editTab=ref<'layers'|'brush'|'artist'|'output'>('layers')
export const region=ref<InkRegion>()
export const busy=ref('')
export const error=ref('')
export const preview=shallowRef<{kind:'paint'|'layer'|'replay';url:string;at?:number;patch?:Partial<InkLayer>;id?:string}>()
export const naming=ref(false)
export const mediumNames:Record<string,string>={dragon:'龙墨',...media}
export const materials=Object.keys(mediumNames) as InkMedium[]
export type Parameter=keyof InkSettings
export const parameters:Record<Parameter,[string,number,number,number]>={
 grain:['纸纹',0,2,1],load:['带漆量',0,1,.75],water:['含水量',0,1,.7],relief:['肌理起伏',0,2,1],flex:['笔毛弹性',0,1,.5],spacing:['纹理间距',.5,2,1],
}
export const controls:Record<InkMedium,Parameter[]>={
 dragon:[],oil:['load','relief','flex','grain'],ink:['water','grain'],watercolor:['water','grain'],
 pastel:['grain'],charcoal:['grain'],hatching:['spacing','grain'],pointillism:['spacing','grain'],woodcut:['spacing','grain'],
}
export const presets:Record<string,InkPoint[]>={
 恒压:[[0,1],[1,1]],
 轻起重按:[[0,.08],[.32,.3],[.76,.95],[1,1]],
 两端收尖:[[0,.02],[.24,.7],[.57,1],[.82,.6],[1,.02]],
 连续提按:[[0,.08],[.22,.95],[.45,.2],[.7,1],[.83,.62],[1,.08]],
}
export const brush=reactive({
 tool:'pen' as InkStroke['kind']|'region'|'pan',
 width:10, opacity:1, color:'#262946', pressure:'curve' as 'curve'|'points'|'none',
 curve:presets.两端收尖.map(v=>[...v] as InkPoint),
 values:[] as number[],
})
export function pathLengths(points:InkPoint[]){
 let length=0
 const ds=points.map(([x,y],i)=>{
  if(i)length+=Math.hypot(x-points[i-1][0],y-points[i-1][1])
  return length
 })
 return ds.map((d,i)=>length?d/length:i/Math.max(1,points.length-1))
}
export function strength(t:number,curve:InkPoint[]){
 const j=curve.findIndex(p=>p[0]>=t)
 if(j<1)return curve[j<0?curve.length-1:0]?.[1]??1
 const [x,y]=curve[j-1],[end,val]=curve[j]
 return y+(val-y)*(t-x)/(end-x)
}
export function pressure(points:InkPoint[],sensor?:number[]){
 if(brush.pressure==='none')return {}
 if(brush.pressure==='curve')return {pressureCurve:brush.curve.map(p=>[p[0],p[1]] as InkPoint)}
 const values=brush.values
 if(sensor?.length===points.length)return {pressure:sensor}
 if(values.length===points.length)return {pressure:[...values]}
 const curve=values.length>1?values.map((v,i):InkPoint=>[i/(values.length-1),v]):brush.curve
 return {pressure:pathLengths(points).map(t=>strength(t,curve))}
}
export function stroke(points:InkPoint[],sensor?:number[]):InkStroke{
 const {color,width,opacity,tool}=brush
 const kind=tool==='eraser'||tool==='line'?tool:'pen'
 return {points,color,width,opacity,kind,...(kind==='eraser'?{}:pressure(points,sensor))}
}
export function target(d=paper.value):InkTarget{
 if(!d)throw Error('请先打开画作。')
 return {id:d.id,revision:d.revision}
}
export async function perform<T>(label:string,fn:()=>Promise<T>){
 if(busy.value){notify('正在'+busy.value+'，请稍后。');return}
 busy.value=label
 error.value=''
 try{return await fn()}
 catch(e){error.value=readable(e);notify(error.value,true)}
 finally{busy.value=''}
}
let sequence=0
export async function refreshPapers(){
 const id=++sequence
 const rows=await bridge.inkStudio('list')
 if(id===sequence)papers.value=rows
}
export function install(d:InkDocument,id?:string){
 ++sequence
 const previous=paper.value?.id===d.id
 const newNotice=d.notice&&(!previous||d.notice!==paper.value?.notice)
 if(!previous)region.value=undefined
 naming.value=false
 const selection=id||(previous?currentId.value:'')
 currentId.value=d.layers.find(x=>x.id===selection)?.id||
   [...d.layers].reverse().find(x=>x.visible&&!x.locked)?.id||d.layers.at(-1)?.id||''
 paper.value=d
 preview.value=undefined
 const {url,layers,canUndo,canRedo,notice,...info}=d
 papers.value=[info,...papers.value.filter(p=>p.id!==d.id)]
 if(notice&&newNotice)notify(notice)
}
export function openPaper(id:string){
 return perform('打开作品',async()=>{install(await bridge.inkStudio('open',{id}))})
}
export type Edit=InkEdit extends infer Q?Q extends InkEdit?Omit<Q,'id'|'revision'>:never:never
export function apply(edit:Edit){
 if(preview.value) {notify('请先返回当前稿或确认画材。');return}
 return perform('保存',async()=>{
  const before=paper.value
  const updated=await bridge.inkStudio('edit',{...target(before),...edit})
  if(updated.id!==before?.id)throw Error('作品已变化，请重新打开。')
  const added=edit.action==='add'?updated.layers.find(l=>!before.layers.some(prior=>prior.id===l.id)):undefined
  install(updated,added?.id)
  return updated
 })
}
export async function fork(){
 const count=preview.value?.kind==='replay'?preview.value.at:undefined
 return perform('另存新版本',async()=>{
  const d=await bridge.inkStudio('fork',{...target(),count})
  install(d)
  notify('已另开版本，原稿保留。')
 })
}
export function previewMaterial(medium:InkMedium,settings:InkSettings){
 const layerId=currentId.value
 const patch={medium,settings:{...settings}}
 return perform('渲染画材预览',async()=>{
  const view=await bridge.inkStudio('edit',{...target(),action:'update',layerId,patch,preview:true})
  if(layerId===currentId.value)preview.value={kind:'paint',url:view.url,id:layerId,patch}
 })
}
export function commitMaterial(){
 const view=preview.value
 if(!view?.patch||view.id!==currentId.value)return
 preview.value=undefined
 return apply({action:'update',layerId:currentId.value,patch:view.patch})
}
export function displayLayer(){
 const layerId=currentId.value
 return perform('查看单层',async()=>{
  const url=await bridge.inkStudio('layer',{...target(),layerId})
  if(layerId===currentId.value)preview.value={kind:'layer',url,id:layerId}
 })
}
export function showFrame(count:number){
 return perform('读取回放',async()=>{
  const url=await bridge.inkStudio('replay',{...target(),count})
  preview.value={kind:'replay',url,at:count}
 })
}
