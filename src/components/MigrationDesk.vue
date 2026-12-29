<script setup lang="ts">
import {computed,nextTick,onBeforeUnmount,ref,shallowRef,watch} from 'vue'
import {ArrowLeft,ArrowUpRight,CheckCircle2,ChevronRight,Database,Download,FileInput,FolderOpen,History,LoaderCircle,MessageCircle,Search,ShieldCheck,UsersRound,X} from 'lucide-vue-next'
import {migration} from '../core/migration'
import type {Batch,ConfigKey,MigrationPreview,MigrationProgress,Result,Selection,Source,Summary} from '../migrationContract'
import {store} from '../store'
import {ui,openRoom,dialog,modelName,effortName} from './ui'
import {fonts,look,current} from './theme'
import {attributes} from './layout'

type Picker='directory'|'file'|'cards'
type Start=Picker|'sources'|'undo'|'export'
type Step='sources'|'select'|'review'|'undo'|'result'|'export'
type Tab='rooms'|'people'|'config'
const emit=defineEmits<{person:[id:string]}>()
const title:Record<Step,string>={sources:'找回旧聊天',select:'选择要合并的内容',review:'确认合并',undo:'上次合并与撤销',result:'操作结果',export:'导出配置与人物卡'}
const sourceLabels:Record<Source['kind'],string>={current:'当前资料',official:'正式版',preview:'预览版',backup:'升级副本',custom:'其他资料'}
const keys:Record<ConfigKey,string>={model:'默认模型',effort:'思考强度',key:'发送快捷键',font:'聊天字号',theme:'主题',look:'外观与背景',layout:'工作台布局'}
const options=Object.keys(keys) as ConfigKey[]
const local=computed<Record<ConfigKey,string>>(()=>({
 model:store.defaults.model?modelName(store.defaults.model):'跟随 Codex',
 effort:store.defaults.effort?effortName(store.defaults.effort):'跟随模型',
 key:ui.key==='ctrl'?'Ctrl + Enter':'Enter',font:ui.font+' px',theme:current.value.name,
 look:fonts[look.value.face].name+' · 气泡圆角 '+look.value.radius+' px'+(look.value.wallpaper?' · 含背景图':''),
 layout:'自定义布局 '+Object.keys(attributes.saved).length+' 个'
}))
const box=ref<HTMLDialogElement>(),area=ref<HTMLElement>(),stage=ref<Step>('sources'),tab=ref<Tab>('rooms')
const query=ref(''),filter=ref<'all'|'group'|'direct'>('all'),page=ref(1),size=40
const sources=shallowRef<Source[]>([]),searched=ref(false),source=shallowRef<MigrationPreview>(),last=shallowRef<Batch|null>(null)
const counts=shallowRef<Summary>(),result=shallowRef<Result>(),done=ref<'merge'|'undo'|'export'>('merge')
const working=ref(''),progress=ref<MigrationProgress>(),problem=ref(''),estimating=ref(false),calcError=ref('')
const selection=ref<Selection>({people:[],rooms:[],config:[]})
const exporting=computed(()=>stage.value==='export')
const fullList=computed(()=>source.value?.rooms||[])
const people=computed(()=>exporting.value?store.people:source.value?.people||[])
const available=computed(()=>options.filter(k=>exporting.value||source.value?.config[k]!==undefined))
const summary=computed(()=>{
 let direct=0,count=0,first=Infinity,end=0
 for(const room of fullList.value){
  if(room.direct)direct++
  count+=room.count
  if(room.start)first=Math.min(first,room.start)
  if(room.end)end=Math.max(end,room.end)
 }
 return {group:fullList.value.length-direct,direct,count,range:Number.isFinite(first)?range(first,end):''}
})
const chosenRooms=computed(()=>new Set(selection.value.rooms))
const required=computed(()=>new Set(fullList.value.filter(r=>chosenRooms.value.has(r.id)).flatMap(r=>r.people)))
const chosenPeople=computed(()=>new Set([...selection.value.people,...required.value]))
const visiblePeople=computed(()=>people.value.filter(p=>chosenPeople.value.has(p.id)))
const pickedNames=computed(()=>fullList.value.filter(r=>chosenRooms.value.has(r.id)).map(r=>r.name))
const missing=computed(()=>options.filter(k=>!available.value.includes(k)).map(k=>keys[k]))
const warnings=computed(()=>{
 const notes=new Set([...(source.value?.warnings||[]),...(counts.value?.warnings||[])])
 const fields=selection.value.config
 if(source.value&&(fields.includes('model')||fields.includes('effort'))){
  const model=fields.includes('model')?source.value.config.model:store.defaults.model
  const effort=fields.includes('effort')?source.value.config.effort:store.defaults.effort
  const spec=model&&model!=='跟随默认'?store.models.find(m=>m.id===model):store.models.find(m=>m.isDefault)
  if(!store.models.length)notes.add('尚未读取本机模型目录，导入后请在「AI 连接」核对默认模型和强度。')
  else if(!spec&&model&&model!=='跟随默认')notes.add('本机模型目录中没有 '+model+'，将保留该偏好，请在使用前重新选择。')
  else if(spec&&effort&&effort!=='跟随默认'&&!spec.efforts.includes(effort))notes.add('当前模型不支持所选强度，请在使用前重新选择。')
 }
 return [...notes]
})
const total=computed(()=>selection.value.rooms.length+selection.value.people.length+selection.value.config.length)
const changedConfig=computed(()=>counts.value?.config??selection.value.config)
const appliedConfig=ref<ConfigKey[]>([])
const changes=computed(()=>counts.value&&!!(counts.value.messages||counts.value.rooms||counts.value.people||counts.value.tasks||changedConfig.value.length))
const locked=computed(()=>store.readOnly||store.savingChange||store.saveError)
const rows=computed(()=>{
 const q=query.value.trim().toLowerCase()
 if(tab.value==='rooms')return fullList.value
  .filter(r=>(filter.value==='all'||r.direct===(filter.value==='direct'))&&r.name.toLowerCase().includes(q))
  .map(r=>({id:r.id,label:r.name,tag:r.direct?'单聊':'群聊',info:[r.count.toLocaleString()+' 条消息',range(r.start,r.end)].filter(Boolean).join(' · '),required:false,selected:chosenRooms.value.has(r.id)}))
 return people.value.filter(p=>(p.name+' '+p.role).toLowerCase().includes(q))
  .map(p=>({id:p.id,label:p.name,tag:'人物卡',info:p.role||'未填写身份',required:required.value.has(p.id),selected:chosenPeople.value.has(p.id)}))
})
const pages=computed(()=>Math.max(1,Math.ceil(rows.value.length/size)))
const visibleRows=computed(()=>rows.value.slice((page.value-1)*size,page.value*size))
const allChecked=computed(()=>rows.value.length>0&&rows.value.every(row=>row.selected))
function selectMany(ids:string[],value:boolean){
 const k=tab.value==='rooms'?'rooms':'people'
 const next=new Set(selection.value[k])
 for(const id of ids)value?next.add(id):next.delete(id)
 selection.value[k]=[...next]
}
const availableRows=computed(()=>rows.value.filter(row=>!row.required).map(row=>row.id))
const sameSource=computed(()=>source.value?.current)
const resultTitle=computed(()=>done.value==='merge'?'合并完成':done.value==='export'?'配置文件已导出':'已处理撤销')
function date(n?:number,time=false){
 if(!n||!Number.isFinite(n))return ''
 const d=new Date(n)
 return d.toLocaleDateString('zh-CN')+(time?' '+d.toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'}):'')
}
function range(start?:number,end?:number){
 const a=date(start),b=date(end)
 return a&&b&&a!==b?a+' – '+b:a||b
}
function describe(e:unknown){
 const text=(e instanceof Error?e.message:String(e)).replace(/^Error invoking remote method '[^']+':\s*(?:Error:\s*)?/,'')
 return text||'无法读取，请重新选择圆桌资料。'
}
function plain():Selection{
 const v=selection.value
 return {rooms:[...v.rooms],people:[...v.people],config:[...v.config]}
}
watch([query,filter,tab],()=>{page.value=1})
watch(tab,()=>{query.value='';filter.value='all'})
watch([stage,page,tab],()=>nextTick(()=>area.value?.scrollTo({top:0})))
let timer=0,counter=0,disposed=false
let detach:(()=>void)|undefined
function forget(){
 ++counter;clearTimeout(timer)
 const token=source.value?.token
 if(token)void migration.close(token).catch(()=>{})
 source.value=undefined;counts.value=undefined;estimating.value=false;calcError.value=''
}
function reset(){
 forget();detach?.();detach=undefined
 sources.value=[];searched.value=false;last.value=null;problem.value='';result.value=undefined
 selection.value={rooms:[],people:[],config:[]}
 query.value='';filter.value='all';page.value=1
}
onBeforeUnmount(()=>{disposed=true;reset()})
function close(){
 if(working.value)return
 box.value?.close()
 reset()
}
async function run(label:string,work:()=>Promise<void>){
 if(working.value||disposed)return
 problem.value='';progress.value=undefined;working.value=label
 try{await work()}catch(e){problem.value=describe(e)}
 finally{working.value='';progress.value=undefined}
}
function estimate(){
 const s=source.value,id=++counter
 clearTimeout(timer);counts.value=undefined;calcError.value=''
 estimating.value=!!(s&&!s.current&&total.value&&stage.value==='select')
 if(!s||!estimating.value)return
 timer=window.setTimeout(async()=>{
  try{
   const value=await migration.estimate(s.token,plain())
   if(counter===id)counts.value=value
  }catch(e){if(counter===id)calcError.value=describe(e)}
  finally{if(counter===id)estimating.value=false}
 },140)
}
watch(selection,()=>{if(stage.value==='select')estimate()},{deep:true,flush:'sync'})
function load(v:MigrationPreview|null){
 if(!v)return
 if(disposed){if(v.token)void migration.close(v.token).catch(()=>{});return}
 forget()
 source.value=v
 stage.value='select'
 tab.value=v.rooms.length?'rooms':v.people.length?'people':'config'
 selection.value={rooms:v.rooms.map(r=>r.id),people:v.rooms.length?[]:v.people.map(p=>p.id),config:[]}
}
function pick(type:Picker){
 return run('正在读取所选资料',async()=>load(await migration.pick(type)))
}
function discover(){
 stage.value='sources'
 return run('正在查找旧版与预览版',async()=>{sources.value=await migration.discover();searched.value=true})
}
async function start(action:Start,id?:string){
 if(working.value||box.value?.open)return
 reset()
 stage.value=action==='undo'||action==='export'?action:'sources'
 box.value?.showModal()
 try{detach=migration.onProgress(p=>{if(working.value)progress.value=p})}
 catch(e){problem.value=describe(e);return}
 if(action==='sources')await discover()
 else if(action==='undo')await history()
 else if(action==='export'){
  tab.value=id?'people':'config'
  if(id&&store.person(id))selection.value.people=[id]
 }else await pick(action)
}
defineExpose({start})
function history(){
 stage.value='undo';last.value=null
 return run('正在读取上一次合并记录',async()=>{last.value=await migration.last()})
}
function back(){
 problem.value=''
 if(stage.value==='review'){stage.value='select';estimate();return}
 forget();query.value='';filter.value='all';page.value=1
 selection.value={rooms:[],people:[],config:[]}
 stage.value='sources'
}
function chooseSource(s:Source){
 if(s.current){findLocal();return}
 return run('正在读取会话与人物卡',async()=>load(await migration.open(s.id)))
}
function findLocal(){close();dialog('switcher')}
function visitRoom(){
 const id=result.value?.roomId
 if(!id||!store.rooms.some(r=>r.id===id))return
 close();openRoom(id)
}
function visitPerson(){
 const id=result.value?.personId
 if(!id||!store.person(id))return
 close();ui.focusId=id;emit('person',id);ui.page='library'
}
function review(){
 if(!changes.value||locked.value||estimating.value||!counts.value)return
 stage.value='review'
}
function apply(){
 const v=source.value
 if(stage.value!=='review'||!v||v.current||locked.value||!changes.value)return
 return run('正在校验并合并资料',async()=>{
  const res=await migration.apply(v.token,plain())
  appliedConfig.value=[...changedConfig.value]
  result.value=res;done.value='merge';stage.value='result'
  forget()
 })
}
function undo(){
 const batch=last.value
 if(!batch||locked.value)return
 return run('正在核对导入后发生的变化',async()=>{
  result.value=await migration.undo(batch.id)
  done.value='undo';stage.value='result'
 })
}
function exportFile(){
 if(!total.value)return
 const data=plain()
 return run('正在准备配置文件',async()=>{
  if(!await migration.exportConfig(data.config,data.people))return
  result.value=undefined;done.value='export';stage.value='result'
 })
}
</script>
<template>
<dialog ref="box" class="migration" aria-labelledby="migration-title" @cancel.prevent="close">
 <header class="row">
  <button v-if="stage==='select'||stage==='review'" class="icon" aria-label="返回上一步" :disabled="!!working" @click="back"><ArrowLeft :size="17"/></button>
  <h2 class="grow" id="migration-title">{{title[stage]}}</h2>
  <button class="icon" aria-label="关闭" :disabled="!!working" @click="close"><X :size="17"/></button>
 </header>
 <div v-if="working" class="progress" role="status">
  <LoaderCircle class="spin" :size="25"/>
  <b>{{progress?.stage||working}}</b>
  <progress v-if="progress" :value="progress.percent" max="100"/>
  <small v-if="progress">{{Math.round(progress.percent)}}%</small>
 </div>
 <template v-else>
  <div v-if="problem" class="error" role="alert">
   <p>{{problem}}</p>
   <small v-if="stage==='sources'">请检查所选文件或目录。旧版正在写入时，可先关闭旧版再重试。</small>
   <button class="link" v-else-if="stage==='review'||stage==='select'" @click="stage='select';back()">重新选择来源</button>
  </div>
  <div v-if="locked&&['review','undo','select'].includes(stage)" class="error" role="alert">{{store.readOnly?'当前资料只读，请先恢复本机资料。':store.saveError?'本机资料尚未保存，请先重试保存。':'当前正在保存，请稍候。'}}</div>
  <div ref="area" class="scroll body">
   <template v-if="stage==='sources'">
    <div class="row spread"><h3>本机圆桌资料</h3><button class="link" @click="discover">{{searched?'重新查找':'查找旧版与预览版'}}</button></div>
    <p class="muted">只查找圆桌的已知资料目录和升级副本。打开来源会先预览，不会修改原件。</p>
    <div v-if="searched" class="source-list">
     <button v-for="s in sources" :key="s.id" class="row source-row" @click="chooseSource(s)">
      <Database :size="18"/><span class="grow"><b class="trim" :title="s.name">{{s.name}}</b><small>{{s.current?'正在使用':sourceLabels[s.kind]}} {{date(s.modified,true)}}</small></span>
      <span v-if="s.current" class="row">查找当前会话 <ArrowUpRight :size="15"/></span>
      <span v-else class="row">预览 <ChevronRight :size="15"/></span>
     </button>
     <p v-if="!sources.some(s=>!s.current)" class="note">{{sources.length?'正式版可能与旧版共用当前资料。请先查找当前会话，或手动选择其他来源。':'如果资料放在其他位置，请直接选择旧版目录或备份文件。'}}</p>
    </div>
    <h3>手动选择</h3>
    <p class="muted">可选圆桌的 JSON 备份、roundtable.sqlite、升级前的 SQLite 副本，或包含资料库的目录。单卡 JSON 支持多选。</p>
    <div class="row wrap">
     <button class="outline" @click="pick('file')"><FileInput :size="16"/>选备份文件</button>
     <button class="outline" @click="pick('directory')"><FolderOpen :size="16"/>选资料目录</button>
     <button class="outline" @click="pick('cards')">选人物卡或配置</button>
    </div>
   </template>
   <template v-else-if="stage==='select'&&sameSource">
    <h3>这是正在使用的资料库</h3>
    <p>旧版本和正式版可能共用一个目录。无需重复导入，可直接按名称查找群聊或单聊。</p>
    <button class="primary" @click="findLocal">查找当前会话<ArrowUpRight :size="15"/></button>
   </template>
   <template v-else-if="stage==='export'||stage==='select'||stage==='review'">
    <div class="summary" v-if="source">
     <div class="row"><b class="grow trim" :title="source.name">{{source.name}}</b><small>{{source.format}} · 版本 {{source.version||'未知'}}</small></div>
     <div class="row wrap metadata">
      <span>{{summary.group}} 个群聊 · {{summary.direct}} 个单聊 · {{summary.count.toLocaleString()}} 条消息 · {{people.length}} 张人物卡</span>
      <span>{{summary.range}}</span>
     </div>
    </div>
    <p class="muted" v-else>将勾选的设置和人物卡保存到一个圆桌配置 JSON，不含聊天记录、工作区或授权。人物设定与背景图可能包含个人信息，请妥善保管。</p>
    <template v-if="stage==='review'">
     <h3>本次选择</h3>
     <div class="review-line" v-if="pickedNames.length"><b>会话 · {{pickedNames.length}}</b><span>{{pickedNames.join('、')}}</span></div>
     <div class="review-line" v-if="visiblePeople.length"><b>人物卡 · {{visiblePeople.length}}</b><span>{{visiblePeople.map(p=>p.name).join('、')}}</span></div>
     <div class="review-line"><b>本机设置</b><span v-if="!changedConfig.length">全部保留</span>
      <div v-else><p v-for="k in changedConfig" :key="k">{{keys[k]}} · {{local[k]}} → {{source?.config[k]}}</p></div>
     </div>
     <div class="note">
      <b class="row"><ShieldCheck :size="16"/>合并前将保存恢复点</b>
      <p>已有聊天和本机授权保留。新成员从只读开始，关闭主动搭话。没有登录、密钥、工作区、原线程或 AGENTS.md 关联。旧任务和审批不会重新运行。</p>
      <p>附件只保留线索，需重新绑定原件。画室工程请在作品库单独迁移。合并完成后，可在设置撤销上一次合并。</p>
     </div>
    </template>
    <template v-else>
     <nav class="row tabs" aria-label="选择内容">
      <button v-if="!exporting" :aria-pressed="tab==='rooms'" @click="tab='rooms'">会话 {{selection.rooms.length}} / {{fullList.length}}</button>
      <button :aria-pressed="tab==='people'" @click="tab='people'">人物卡 {{visiblePeople.length}} / {{people.length}}</button>
      <button :aria-pressed="tab==='config'" @click="tab='config'">配置 {{selection.config.length}} / {{available.length}}</button>
     </nav>
     <template v-if="tab==='config'">
      <p v-if="!exporting">仅勾选的项目会更新本机设置。模型不可用时，请重新选择。</p>
      <div class="options">
       <label class="option" v-for="k in available" :key="k">
        <input type="checkbox" v-model="selection.config" :value="k"><b>{{keys[k]}}</b>
        <span><small>{{exporting?'当前':'本机'}} · {{local[k]}}</small><span v-if="source">来源 · {{source.config[k]}}<small v-if="counts&&selection.config.includes(k)&&!changedConfig.includes(k)">与本机相同，不重复更新</small></span></span>
       </label>
      </div>
      <p v-if="missing.length" class="note">来源未提供{{missing.join('、')}}，保留本机设置。</p>
     </template>
     <template v-else>
      <div class="row">
       <label class="search grow"><Search :size="15"/><input type="search" v-model="query" :placeholder="tab==='rooms'?'查找会话':'查找人物或身份'"></label>
       <select v-if="tab==='rooms'" v-model="filter" aria-label="按会话类型筛选"><option value="all">全部会话</option><option value="group">仅群聊</option><option value="direct">仅单聊</option></select>
      </div>
      <div class="row spread selectbar">
       <label class="row"><input type="checkbox" :disabled="!availableRows.length" :checked="allChecked" :indeterminate="!allChecked&&rows.some(r=>r.selected)" @change="selectMany(availableRows,!allChecked)">{{query||filter!=='all'?'全选筛选结果':'全选'}} · {{rows.length}}</label>
       <button class="link" v-if="rows.length" :disabled="!availableRows.length" @click="selectMany(availableRows,false)">取消选择</button>
      </div>
      <div class="options" v-if="rows.length">
       <label v-for="r in visibleRows" :key="tab+r.id" class="row item">
        <input type="checkbox" :checked="r.selected" :disabled="r.required" @change="selectMany([r.id],!r.selected)">
        <MessageCircle v-if="r.tag==='单聊'" :size="16"/><UsersRound v-else-if="r.tag==='群聊'" :size="16"/>
        <span class="grow"><b class="trim" :title="r.label">{{r.label}}</b><small class="trim">{{r.info}}</small></span>
        <small>{{r.required?'随会话带入':r.tag}}</small>
       </label>
      </div>
      <p class="note" v-else>{{query||filter!=='all'?'没有匹配的结果，请调整筛选条件。':tab==='rooms'?'此来源没有可选会话，可查看人物卡和配置。':'暂时没有可选人物卡。'}}</p>
      <div v-if="pages>1" class="row pages"><button class="link" :disabled="page<=1" @click="page--">上一页</button>{{page}} / {{pages}}<button class="link" :disabled="page>=pages" @click="page++">下一页</button></div>
      <p v-if="!exporting&&selection.rooms.length" class="muted">所选会话的必要成员自动带入。要移除这些人物，请先取消对应会话。</p>
     </template>
    </template>
    <details v-if="counts?.conflicts.length" :open="stage==='review'" class="conflicts">
     <summary>发现 {{counts.conflicts.length}} 项冲突 · 默认保留两份</summary>
     <p v-for="(text,i) in counts.conflicts" :key="i">{{text}}</p>
    </details>
    <details v-if="warnings.length" :open="stage==='review'" class="conflicts">
     <summary>需留意 {{warnings.length}} 项</summary>
     <p v-for="(text,i) in warnings" :key="i">{{text}}</p>
    </details>
   </template>
   <template v-else-if="stage==='undo'">
    <template v-if="last">
     <div class="summary"><b>{{last.name}}</b><small>{{date(last.at,true)}}</small></div>
     <p>上次新增 {{last.rooms}} 个会话、{{last.people}} 张人物卡、{{last.messages}} 条消息<span v-if="last.tasks">、{{last.tasks}} 条历史任务</span>。</p>
     <p v-if="last.config.length">更新过的配置 · {{last.config.map(k=>keys[k]).join('、')}}</p>
     <div class="note">只撤销上次合并中尚未修改、也未被后续记录使用的内容。之后的新消息和依赖会保留，无法撤销的项目会列在结果中。</div>
    </template>
    <p v-else-if="!problem" class="note">本机没有可撤销的合并记录。</p>
   </template>
   <template v-else-if="stage==='result'">
    <div class="success"><CheckCircle2 :size="32"/><h2>{{resultTitle}}</h2></div>
    <div v-if="result" class="note">
     <p>{{done==='undo'?'已移除':'已新增'}} {{result.rooms}} 个会话、{{result.messages.toLocaleString()}} 条消息、{{result.people}} 张人物卡<span v-if="result.tasks">、{{result.tasks}} 条历史任务</span>。</p>
     <p v-if="done==='merge'&&appliedConfig.length">已更新 · {{appliedConfig.map(k=>keys[k]).join('、')}}</p>
     <p v-if="result.skipped">已跳过 {{result.skipped}} 项。</p>
    </div>
    <p v-for="(w,i) in result?.warnings" :key="i">{{w}}</p>
    <p v-if="done==='merge'&&result?.batchId" class="muted">如需撤销，打开「设置 → 备份和恢复 → 上次合并与撤销」。</p>
    <p v-if="done==='export'">已导出 {{selection.people.length}} 张人物卡和 {{selection.config.length}} 项设置。</p>
   </template>
  </div>
  <footer class="row">
   <div class="grow footer-copy" aria-live="polite">
    <template v-if="(stage==='select'||stage==='review')&&!sameSource">
     <span v-if="estimating">正在核对重复项和冲突…</span>
     <template v-else-if="calcError"><span class="danger">{{calcError}}</span> <button class="link" @click="estimate">重试预览</button></template>
     <template v-else-if="counts">
      <b v-if="changes">预计新增 {{counts.rooms}} 个会话 · {{counts.messages.toLocaleString()}} 条消息 · {{counts.people}} 张人物卡<span v-if="counts.tasks"> · {{counts.tasks}} 条历史任务</span></b>
      <b v-else>所选记录或设置均已在本机，无需重复合并</b>
      <small>{{counts.existing}} 项已有 · {{counts.files}} 个附件待绑定 · 更新 {{changedConfig.length}} 项设置<span v-if="counts.conflicts.length"> · {{counts.conflicts.length}} 项冲突</span></small>
     </template>
     <span v-else>请选择会话、人物卡或配置。</span>
    </template>
    <span v-if="stage==='export'">{{selection.people.length}} 张人物卡 · {{selection.config.length}} 项设置</span>
   </div>
   <button class="outline" @click="close">{{stage==='result'||stage==='undo'&&!last?'关闭':'取消'}}</button>
   <button v-if="stage==='select'&&!sameSource" class="primary" :disabled="!changes||locked||estimating" @click="review">核对合并内容</button>
   <button v-if="stage==='review'" class="primary" :disabled="locked||!changes" @click="apply">确认合并</button>
   <button v-if="stage==='export'" class="primary" :disabled="!total" @click="exportFile"><Download :size="15"/>保存配置文件</button>
   <button v-if="stage==='undo'&&last" class="outline danger" :disabled="locked" @click="undo"><History :size="15"/>撤销上次合并</button>
   <template v-if="stage==='result'&&result&&done==='merge'">
    <button v-if="result.roomId&&store.rooms.some(r=>r.id===result?.roomId)" class="primary" @click="visitRoom">打开导入的会话</button>
    <button v-else-if="result.personId&&store.person(result.personId)" class="primary" @click="visitPerson">查看人物卡</button>
   </template>
  </footer>
 </template>
</dialog>
</template>
<style scoped>
.migration{padding:0;border:1px solid var(--line);border-radius:19px;color:var(--ink);background:var(--white);box-shadow:var(--shadow);width:min(734px,94vw);max-height:91vh;overflow:hidden;outline:none;font-size:13px}
.migration[open]{display:flex;flex-direction:column}
.migration::backdrop{background:#1116315c}
header,footer{padding:15px 22px;flex:none}
header{border-bottom:1px solid var(--line)}
header h2{font-size:17px}
footer{border-top:1px solid var(--line)}
.footer-copy{line-height:1.7;max-height:14vh;overflow:auto;overflow-wrap:anywhere}
.footer-copy small,.summary small,.option>span>small{display:block}
.body{padding:19px 25px;display:flex;flex-direction:column;gap:12px;overflow-wrap:anywhere}
.body>*{flex:none;min-width:0}
.body .search{flex:1}
.wrap{flex-wrap:wrap}
.source-list,.options{border:1px solid var(--line);border-radius:12px;overflow:hidden}
.source-row,.item,.option{padding:9px 14px;width:100%;text-align:left;cursor:pointer;gap:12px}
.source-row:hover,.item:hover,.option:hover{background:var(--light)}
.source-row+.source-row,.item+.item,.option+.option{border-top:1px solid var(--line)}
.source-row b,.item b{display:block;font-weight:550;line-height:1.7;font-size:14px}
.source-row small,.item small{display:block;line-height:1.6}
.source-row svg,.item svg{color:var(--muted)}
.source-row span.row,.success svg,.progress svg{color:var(--accent)}
.source-list .note{border-radius:0}
.summary{border-radius:12px;background:var(--light);padding:12px 15px}
.summary b{font-size:14px}
.metadata{margin-top:4px;color:var(--text);font-size:12px;justify-content:space-between}
.tabs{gap:16px;border-bottom:1px solid var(--line)}
.tabs button{padding:7px 3px 10px;color:var(--text);border-bottom:2px solid transparent}
.tabs button[aria-pressed=true]{font-weight:600;color:var(--accent);border-bottom-color:var(--accent)}
.selectbar{padding:0 14px;margin-bottom:-4px;color:var(--text)}
.selectbar label{gap:12px;cursor:pointer}
input[type=checkbox]{width:15px;height:15px;padding:0;margin:0;flex:none;cursor:pointer}
.item:has(input:disabled),input:disabled{cursor:default}
.item:has(input:disabled){background:var(--light)}
.option{display:grid;grid-template-columns:auto 122px 1fr;align-items:center}
.option b{font-weight:550}
.option>span{min-width:0}
.pages{justify-content:center;gap:18px}
.review-line{display:grid;grid-template-columns:125px 1fr;gap:10px;line-height:1.8;color:var(--text)}
.review-line span{max-height:13vh;overflow:auto}
.conflicts{padding:10px 14px;background:var(--light);border-radius:10px}
.conflicts summary{font-weight:600}
.conflicts p,.note p{padding-top:5px}
.success,.progress{display:grid;justify-items:center;gap:10px;padding:24px}
.progress{padding:62px}
.progress progress{accent-color:var(--accent);width:min(268px,80%)}
.error{background:color-mix(in srgb,var(--danger) 8%,var(--white));color:var(--danger);padding:10px 22px;line-height:1.75;max-height:18vh;overflow:auto;flex:none;overflow-wrap:anywhere}
.error small{color:var(--text)}
@media(max-height:720px){
 header,footer{padding:10px 18px}
 .body{padding:14px 19px;gap:9px}
 .item,.option,.summary{padding-block:7px}
}
</style>
