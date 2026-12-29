<script setup lang="ts">
import { computed, nextTick, onMounted, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { VueFlow, Background, Handle, Position, type VueFlowInstance, type Connection, type Node, type Edge } from '@xyflow/vue'
import '@xyflow/vue/style.css'
import {
  Play, Plus, Copy, Save, Pause, Trash2, Square, ZoomIn, ZoomOut, Maximize, PanelLeft, PanelRight, ChevronDown, CircleCheck, LoaderCircle,
  CirclePlay, UserRound, GitFork, Combine, Split, Hand, ClipboardCheck, FileOutput, Flag, History, FilePlus2, SlidersHorizontal, FlaskConical,
  CircleAlert, CornerDownLeft, Download, Paperclip, X, ArrowRight, Check, MessagesSquare, Workflow, FileCheck2, LockKeyhole, ListChecks,
} from 'lucide-vue-next'
import { store } from '../store'
import { bridge } from '../bridge'
import { clone, uid } from '../core/entities'
import { mergeFiles } from '../core/references'
import { workflowViews,ui, attempt, notify, dialog, jump, modelName, effortName, clock } from '../components/ui'
import Choice from '../components/Choice.vue'
import Portrait from '../components/Portrait.vue'
import { agent, kinds, check, stage, wire, template, related, outputs, modelPlan, stageFiles, signature, type Kind, type Recipe, type Stage, type State, type Trace } from './graph'
import { begin, action, pause, stop, resume, recover, live, finished } from './runner'
import './studio.css'

const symbols={ start:CirclePlay,member:UserRound,parallel:GitFork,merge:Combine,condition:Split,confirm:Hand,review:ClipboardCheck,deliver:FileOutput,end:Flag }
const stateNames:Record<State,string>={running:'运行中',paused:'已暂停',approval:'待确认',completed:'已完成',failed:'待处理',stopped:'已停止'}
const colors:Record<Kind,string>={start:'#2a937e',member:'#7360d6',parallel:'#2588ba',merge:'#4780d2',condition:'#ac702f',confirm:'#b57532',review:'#b46948',deliver:'#18866e',end:'#18866e'}
const items=computed(()=>store.room.workflows as Recipe[])
const key=ref(''),chosen=ref(''),line=ref(''),record=ref(''),tab=ref<'edit'|'runs'>('edit')
const left=ref(window.innerWidth>=1050),right=ref(true),menu=ref(false),errors=ref<string[]>([]),feedback=ref('')
const canvas=ref<HTMLElement>(), instance=shallowRef<VueFlowInstance>()
const zoom=ref(1)
const flow=computed(()=>items.value.find(f=>f.id===key.value)||items.value[0])
const current=computed(()=>flow.value?.records?.[0])
const trace=computed(()=>flow.value?.records?.find(t=>t.id===record.value)||current.value)
const locked=computed(()=>!!current.value&&!finished(current.value))
const nodes=computed<Node[]>({get:()=>flow.value?.nodes||[],set:v=>{if(flow.value&&!locked.value)flow.value.nodes=v as Recipe['nodes']}})
const edges=computed<Edge[]>({get:()=>flow.value?.edges||[],set:v=>{if(flow.value&&!locked.value)flow.value.edges=v as Recipe['edges']}})
const selected=computed(()=>flow.value?.nodes.find(n=>n.id===chosen.value))
const edge=computed(()=>flow.value?.edges.find(e=>e.id===line.value))
const d=computed(()=>selected.value?.data)
const p=computed(()=>store.member(d.value?.personId||''))
const plan=computed(()=>flow.value?modelPlan(flow.value):{})
const model=computed(()=>{
  const entry=(locked.value?current.value?.plan?.[chosen.value]:undefined)||plan.value[chosen.value]
  return entry?.used?entry.next:entry?.choice
})
const inputFiles=computed(()=>selected.value?stageFiles(flow.value,selected.value,locked.value?current.value:undefined):[])
const exporting=ref(false)
const result=computed(()=>trace.value?.results[chosen.value])
const task=computed(()=>store.getRun(result.value?.runId||''))
const pending=computed(()=>current.value ? flow.value.nodes.filter(n=>['approval','uncertain','error'].includes(current.value.results[n.id]?.status)):[])
const shared=computed(()=>mergeFiles(store.messages.flatMap(m=>m.attachments).filter(file=>file.path)))
const checking=ref(false)
const ancestors=computed(()=>!selected.value?[]:flow.value.nodes.filter(n=>n.id!==chosen.value&&related(flow.value,chosen.value,true).has(n.id)&&agent(n.data)))
const width=computed(()=>left.value?'184px':'0px')
function switchFlow(id:string) {
  key.value=id; chosen.value=flow.value?.nodes[0]?.id||''; line.value='';record.value='';errors.value=[];menu.value=false
  if(flow.value)flow.value.records??=[]
  if(current.value)recover(flow.value,current.value)
  tab.value=locked.value?'runs':'edit'
}
function addFlow(blank=false) {
  const f=template(blank)
  if(items.value.some(x=>x.name===f.name))f.name+=' '+(items.value.length+1)
  store.saveWorkflow(f)
  switchFlow(f.id)
}
function initialize(){
  const view=workflowViews.get(store.currentId)
  if(!items.value.length)addFlow()
  else if(ui.flowTo&&items.value.some(f=>f.id===ui.flowTo)){
    switchFlow(ui.flowTo)
    ui.flowTo=''
    const first=pending.value[0]
    if(first){chosen.value=first.id;right.value=true;tab.value='runs'}
  }
  else if(view&&items.value.some(f=>f.id===view.key)){
    switchFlow(view.key)
    chosen.value=view.chosen;left.value=view.left;right.value=view.right;tab.value=view.tab;record.value=view.record
  }
  else switchFlow(items.value.find(f=>f.records?.[0]&&!finished(f.records[0]))?.id||items.value[0].id)
}
initialize()
const mountedId=store.currentId
onBeforeUnmount(()=>workflowViews.set(mountedId,{key:key.value,chosen:chosen.value,left:left.value,right:right.value,tab:tab.value,record:record.value}))
watch(()=>store.currentId,initialize)
watch(()=>ui.flowTo,v=>{if(v)initialize()})
watch(()=>current.value?.state,state=>{
  if(state==='approval'||state==='failed'){selectNode(pending.value[0]?.id||'');tab.value='runs'}
  if(state==='completed'){selectNode(flow.value.nodes.find(n=>n.data.kind==='end'&&current.value.results[n.id]?.status==='done')?.id||'');tab.value='runs'}
})
function duplicate(){
  const copy=clone(flow.value)
  copy.id=uid();copy.name+=' 副本';copy.records=[]
  store.saveWorkflow(copy);switchFlow(copy.id)
}
function remove(){
  const f=flow.value
  if(locked.value||!confirm('删除「'+f.name+'」及其运行记录？群聊消息会保留。'))return
  store.removeWorkflow(f.id)
  switchFlow(items.value[0]?.id||'')
}
async function save(){
  await nextTick()
  await store.flush()
  if(!store.error)notify('工作流已保存到「'+store.room.name+'」')
}
function selectNode(id:string){
  chosen.value=id;line.value='';feedback.value=''
  if(id)right.value=true
  if(locked.value)tab.value='runs'
}
function selectLine(id:string){line.value=id;chosen.value='';tab.value='edit';right.value=true}
function removeSelected(){
  if(locked.value||(!chosen.value&&!line.value))return
  const f=flow.value, id=chosen.value
  f.edges=f.edges.filter(e=>e.id!==line.value&&e.source!==id&&e.target!==id)
  f.nodes=f.nodes.filter(n=>n.id!==id)
  for(const n of f.nodes)if(id&&n.data.returnTo===id)n.data.returnTo=''
  line.value='';chosen.value='';errors.value=[]
}
function keydown(e:KeyboardEvent){
  if(e.key!=='Delete'||ui.modal||(e.target as Element)?.closest('input,textarea,select,[contenteditable]'))return
  if(!locked.value)removeSelected()
}
onMounted(()=>window.addEventListener('keydown',keydown))
onBeforeUnmount(()=>window.removeEventListener('keydown',keydown))
function connect(c:Connection){
  const f=flow.value
  if(locked.value||!c.source||!c.target||c.source===c.target||f.edges.some(e=>e.source===c.source&&e.target===c.target))return
  if(related(f,c.target).has(c.source)){notify('不能连接成环，请在评审节点内配置返工。',true);return}
  const n=f.nodes.find(n=>n.id===c.source)
  const routes=outputs(f,c.source)
  if(n?.data.kind==='condition'&&routes.length>=2){notify('条件节点只能有两条出线。',true);return}
  f.edges=[...f.edges,wire(c.source,c.target,n?.data.kind==='condition'?(routes.some(e=>e.data?.route==='yes')?'no':'yes'):undefined)]
  errors.value=[]
}
function reverseRoute(){
  if(!edge.value)return
  for(const e of outputs(flow.value,edge.value.source)){
    if(!e.data?.route)continue
    e.data.route=e.data.route==='yes'?'no':'yes'
    e.label=e.data.route==='yes'?'满足':'不满足'
  }
}
function addNode(kind:Kind,personId='',at?:{x:number;y:number}){
  if(locked.value||!flow.value)return
  const bounds=canvas.value?.getBoundingClientRect()
  const center=at||instance.value?.screenToFlowPosition({x:(bounds?.x||0)+(bounds?.width||0)/2,y:(bounds?.y||0)+(bounds?.height||0)/2})||{x:180,y:180}
  let x=Math.round(center.x-112),y=Math.round(center.y-45)
  const used=flow.value.nodes
  if(!at)while(used.some(n=>Math.abs(n.position.x-x)<215&&Math.abs(n.position.y-y)<95)){x+=38;y+=45}
  const n=stage(kind,x,y,{personId:personId||(['member','review'].includes(kind)?store.members[0]?.id||'':'')})
  flow.value.nodes=[...flow.value.nodes,n];selectNode(n.id);tab.value='edit'
  if(!at)void nextTick(fit)
}
function drag(e:DragEvent,kind:Kind,personId=''){e.dataTransfer?.setData('application/roundtable-stage',JSON.stringify([kind,personId]))}
function drop(e:DragEvent){
  const value=e.dataTransfer?.getData('application/roundtable-stage')
  if(!value)return
  const [kind,personId]=JSON.parse(value) as [Kind,string]
  if(Object.hasOwn(kinds,kind))addNode(kind,personId,instance.value?.screenToFlowPosition({x:e.clientX,y:e.clientY}))
}
function fit(){void instance.value?.fitView({padding:0.09,maxZoom:1.12,duration:190})}
function initFlow(api:VueFlowInstance){instance.value=api;zoom.value=flow.value?.viewport?.zoom||1}
function move(viewport:{x:number;y:number;zoom:number}){
  zoom.value=viewport.zoom
  if(flow.value)flow.value.viewport={...viewport}
}
function toggle(side:'left'|'right'){
  if(side==='left')left.value=!left.value
  else right.value=!right.value
  void nextTick(fit)
}
function inspect(demo:boolean){
  errors.value=check(flow.value,demo)
  if(errors.value.length){right.value=true;return false}
  return true
}
async function start(demo:boolean){
  if(locked.value||checking.value||!inspect(demo))return
  if(!demo){
    const f=flow.value
    const fingerprint=signature(f,store.currentId)
    const files=mergeFiles(...f.nodes.filter(n=>agent(n.data)).map(n=>stageFiles(f,n)))
    const ids=new Set(f.nodes.filter(n=>agent(n.data)).map(n=>store.member(n.data.personId)?.agentFileId).filter(Boolean))
    if(files.length||ids.size){
      checking.value=true
      try {
        if(files.length)await bridge.verifyFiles(files.map(file=>file.path))
        await Promise.all([...ids].map(id=>bridge.agentFileInfo(id!)))
      }
      catch(e){notify(e instanceof Error?e.message:String(e),true);return}
      finally {checking.value=false}
      if(flow.value!==f||locked.value||signature(f,store.currentId)!==fingerprint||!inspect(false))return
    }
    const lines=flow.value.nodes.filter(n=>agent(n.data)).map(n=>{
      const p=store.member(n.data.personId)!, c=plan.value[n.id].choice
      return [n.data.title,p.name,modelName(c.model)+'（'+c.modelSource+'）',effortName(c.effort)+'（'+c.effortSource+'）',n.data.write?'需授权写入 '+(p.membership.cwd||store.room.workspace):'只读',...stageFiles(f,n).map(f=>f.path)].join(' · ')
    })
    if(!confirm('正式运行将调用 Codex 并将回复发布到「'+store.room.name+'」。临时选择只用于所列节点的首次执行。\n\n'+lines.join('\n')+'\n\n确认运行？'))return
  }
  record.value='';tab.value='runs';right.value=true;chosen.value=flow.value.nodes.find(n=>n.data.kind==='start')?.id||''
  void attempt(()=>begin(flow.value,demo))
}
function decide(decision:'accept'|'return'|'retry'|'confirmed') {
  if(!selected.value||!current.value)return
  void attempt(()=>action(flow.value,current.value,selected.value!,decision,feedback.value))
  feedback.value=''
  if(pending.value.length)selectNode(pending.value[0].id)
}
async function attach(folder=false){
  const data=d.value
  if(!data)return
  const files=folder?await bridge.pickDirectories():await bridge.pickFiles()
  if(locked.value)return
  data.files=mergeFiles(data.files,files)
}
function reuse(event:Event){
  const select=event.target as HTMLSelectElement
  const ref=shared.value.find(file=>file.id===select.value)
  if(ref&&d.value&&!locked.value)d.value.files=mergeFiles(d.value.files,[ref])
  select.value=''
}
async function download(){
  if(!result.value?.text||!trace.value||exporting.value)return
  const t=trace.value, n=selected.value!, f=flow.value, r=result.value
  const name=(n.data.output||n.data.title||'工作流产物')+(t.demo?'-模拟':'')
  exporting.value=true
  try {
    const format=n.data.format||'json'
    const saved=format==='json'
      ?await bridge.exportJson(name+'.json',{workflow:f.name,node:n.data.title,simulation:t.demo,started:t.started,content:r.text})
      :await bridge.exportText(name+'.'+format,(t.demo?'本地模拟产物\n\n':'')+r.text)
    if(!saved)return
    if(r.gate==='deliver'&&r.status==='approval'&&!finished(t))action(f,t,n,'saved')
    notify('交付文件已保存')
  }finally{exporting.value=false}
}
function nodeNote(id:string){
  const n=flow.value.nodes.find(n=>n.id===id)!
  const r=trace.value?.results[id]
  if(tab.value==='runs'&&r)return store.getRun(r.runId||'')?.progress||r.note
  const person=store.member(n.data.personId)
  if(n.data.unassigned&&!person)return '待重新指派'
  if(agent(n.data))return person?person.name+' · '+(person.role||kinds[n.data.kind]):'请选择成员'
  if(n.data.kind==='condition')return '包含 '+(n.data.keyword||'待设置')
  return n.data.task||({end:'汇集最终产物',parallel:'向所有支路传递',merge:'合并上游结果',deliver:'整理并导出文件'} as Record<string,string>)[n.data.kind]||kinds[n.data.kind]
}
function stageOf(id:string):Stage{return flow.value.nodes.find(n=>n.id===id)!}
function focusRecord(t:Trace){record.value=t.id;tab.value='runs';right.value=true}
</script>
<template>
<div class="wf">
  <header class="wf-head row">
    <button class="icon" title="节点库" @click="toggle('left')"><PanelLeft/></button>
    <div class="wf-picker">
      <button class="row" @click="menu=!menu"><Workflow :size="19"/><strong class="trim">{{flow?.name||'选择工作流'}}</strong><ChevronDown :size="15"/></button>
      <template v-if="menu">
        <div class="dismiss" @click="menu=false"></div>
        <div class="popover scroll">
          <button v-for="f in items" :key="f.id" :class="{selected:f.id===key}" @click="switchFlow(f.id)"><Workflow/><span class="trim grow">{{f.name}}</span><span v-if="f.records?.[0]&&!finished(f.records[0])" class="tag">{{stateNames[f.records[0].state]}}</span></button>
          <button @click="addFlow(true)"><FilePlus2/>新建空白流程</button>
          <button @click="addFlow()"><GitFork/>使用提案与评审模板</button>
        </div>
      </template>
    </div>
    <small class="wf-room trim">{{store.room.name}}</small>
    <span v-if="store.room.demo" class="tag wf-room">演示群</span>
    <div class="grow"></div>
    <template v-if="flow">
      <template v-if="!locked">
        <button class="icon" title="复制工作流" @click="duplicate"><Copy/></button>
        <button class="icon" title="删除工作流" @click="remove"><Trash2/></button>
        <button class="icon" title="保存工作流" @click="attempt(save)"><Save/></button>
        <button class="outline" title="检查节点、连线、成员和权限" @click="inspect(store.room.demo)&&notify('流程检查通过')"><ListChecks :size="16"/>检查</button>
        <button class="primary" @click="start(true)"><FlaskConical :size="16"/>模拟运行</button>
        <button class="outline" :disabled="store.room.demo||checking" :title="store.room.demo?'演示群不调用真实模型':'调用群成员的 Codex 分支'" @click="start(false)"><Play :size="15"/>{{checking?'检查附件':'正式运行'}}</button>
      </template>
      <template v-else>
        <span class="tag">{{current.demo?'模拟':'正式'}} · {{stateNames[current.state]}}</span>
        <button v-if="current.state==='running'" class="outline" title="等待正在执行的节点完成" @click="pause(current)"><Pause :size="14"/>暂停</button>
        <button v-else-if="current.state==='paused'" :disabled="live(current)" class="primary" @click="attempt(()=>resume(flow,current))"><Play :size="14"/>{{live(current)?'等待当前批次':'继续'}}</button>
        <button v-else class="outline" @click="focusRecord(current);selectNode(pending[0]?.id||'')">查看待办</button>
        <button class="outline danger" @click="stop(current)"><Square :size="13"/>停止</button>
      </template>
    </template>
    <button class="icon" title="节点与记录" @click="toggle('right')"><PanelRight/></button>
  </header>
  <div v-if="!flow" class="empty"><b>这个会话还没有工作流</b><div class="row"><button class="outline" @click="addFlow(true)">新建空白流程</button><button class="primary" @click="addFlow()">使用提案与评审模板</button></div></div>
  <div v-else class="wf-grid" :style="{'--wf-left':width,'--wf-right':right?'clamp(262px, 25vw, 334px)':'0px'}">
    <aside v-if="left" class="wf-palette scroll">
      <div class="wf-section row spread"><h3>节点库</h3><small>拖入画布</small></div>
      <button v-for="(label,kind) in kinds" :key="kind" class="row" :disabled="locked" :draggable="!locked" @dragstart="drag($event,kind)" @click="addNode(kind)">
        <i :style="{'--stage':colors[kind]}"><component :is="symbols[kind]" :size="16"/></i>{{label}}
      </button>
      <div class="wf-section row spread"><h3>群成员</h3><small>{{store.members.length}}</small></div>
      <button v-for="m in store.members" :key="m.id" class="row" :disabled="locked" :draggable="!locked" @dragstart="drag($event,'member',m.id)" @click="addNode('member',m.id)">
        <Portrait :avatar="m.avatar" :name="m.name" :color="m.color" :size="28"/>
        <div class="trim"><div class="trim">{{m.name}}</div><small>{{m.role}}</small></div>
      </button>
      <button v-if="!store.room.direct" class="row link" :disabled="locked" @click="dialog('invite')"><Plus :size="17"/>添加成员</button>
    </aside>
    <section ref="canvas" class="wf-canvas" @dragover.prevent @drop.prevent="drop">
      <VueFlow :key="flow.id" v-model:nodes="nodes" v-model:edges="edges" :fit-view="!flow.viewport" :default-viewport="flow.viewport" :fit-view-options="{padding:.09,maxZoom:1.12}"
        :delete-key-code="null" :min-zoom=".18" :max-zoom="2.2" :nodes-draggable="!locked" :nodes-connectable="!locked" :elements-selectable="!locked"
        @init="initFlow" @connect="connect" @move-end="move($event.viewport)" @node-click="selectNode($event.node.id)" @edge-click="selectLine($event.edge.id)" @pane-click="selectNode('')">
        <Background :gap="19" :size="1.3" color="var(--wf-dot)" />
        <template #node-stage="{id}">
          <div v-if="stageOf(id)" class="wf-stage" :class="[chosen===id?'focused':'',tab==='runs'?trace?.results[id]?.status:'']" :style="{'--stage':colors[stageOf(id).data.kind]}">
            <Handle v-if="stageOf(id).data.kind!=='start'" type="target" :position="Position.Top"/>
            <div class="row">
              <Portrait v-if="agent(stageOf(id).data)&&store.member(stageOf(id).data.personId)" :avatar="store.member(stageOf(id).data.personId)?.avatar" :name="store.member(stageOf(id).data.personId)?.name" :size="36"/>
              <i v-else><component :is="symbols[stageOf(id).data.kind]" :size="19"/></i>
              <div class="grow">
                <div class="row"><small>{{kinds[stageOf(id).data.kind]}}</small><LockKeyhole v-if="stageOf(id).data.write" :size="12"/></div>
                <strong class="trim">{{stageOf(id).data.title}}</strong>
              </div>
              <template v-if="tab==='runs'&&trace?.results[id]">
                <LoaderCircle v-if="trace.results[id].status==='active'" class="spin" :size="17"/>
                <CircleCheck v-else-if="trace.results[id].status==='done'" class="wf-ok" :size="17"/>
                <CircleAlert v-else-if="['error','uncertain','approval'].includes(trace.results[id].status)" class="danger" :size="17"/>
              </template>
              <CornerDownLeft v-else-if="stageOf(id).data.returnTo" :size="15"/>
            </div>
            <p class="trim">{{nodeNote(id)}}</p>
            <Handle v-if="stageOf(id).data.kind!=='end'" type="source" :position="Position.Bottom"/>
          </div>
        </template>
      </VueFlow>
      <div class="wf-controls row">
        <button class="icon tiny" title="缩小" @click="instance?.zoomOut()"><ZoomOut/></button>
        <small>{{Math.round(zoom*100)}}%</small>
        <button class="icon tiny" title="放大" @click="instance?.zoomIn()"><ZoomIn/></button>
        <button class="icon tiny" title="适应画布" @click="fit"><Maximize/></button>
      </div>
      <div v-if="locked||tab==='runs'&&trace" class="wf-status row">
        <span :class="['tag',{'warn':!trace.demo}]">{{trace.demo?'本地模拟':'Codex'}}</span>
        {{stateNames[trace.state]}} · {{Object.values(trace.results).filter(r=>r.status==='done').length}} / {{Object.keys(trace.results).length}}
      </div>
    </section>
    <aside v-if="right" class="wf-right">
      <div class="filters">
        <button :class="{chosen:tab==='edit'}" @click="tab='edit'"><SlidersHorizontal :size="15"/> 节点设置</button>
        <button :class="{chosen:tab==='runs'}" @click="tab='runs'"><History :size="15"/> 运行记录</button>
      </div>
      <div class="wf-form scroll">
        <div v-if="errors.length" class="wf-warning break">
          <div class="row spread"><b>运行前请检查</b><button class="icon tiny" @click="errors=[]"><X/></button></div>
          <p v-for="e in errors" :key="e">{{e}}</p>
        </div>
        <template v-if="tab==='edit'">
          <small v-if="locked">本次流程结束后可编辑节点。</small>
          <label class="field">工作流名称<input v-model="flow.name" :disabled="locked" maxlength="48"/></label>
          <div class="wf-rule"></div>
          <template v-if="selected&&d">
            <div class="row spread"><h3 class="row"><component :is="symbols[d.kind]" :size="16"/>{{kinds[d.kind]}}</h3><button class="icon tiny" title="删除节点" :disabled="locked" @click="removeSelected"><Trash2/></button></div>
            <fieldset :disabled="locked">
              <label class="field">节点名称<input v-model="d.title" maxlength="36"/></label>
              <template v-if="['member','merge','review'].includes(d.kind)">
                <label class="field">执行成员<select v-model="d.personId" @change="d.write=false;d.unassigned=false">
                  <option value="">{{d.unassigned?'待重新指派':d.kind==='merge'?'直接合并上游文本':'选择本群成员'}}</option>
                  <option v-for="m in store.members" :value="m.id" :key="m.id">{{m.name}} · {{m.role}}</option>
                </select></label>
              </template>
              <label v-if="agent(d)||['start','confirm'].includes(d.kind)" class="field">{{d.kind==='start'?'输入简报':d.kind==='confirm'?'确认事项':'任务要求'}}<textarea v-model="d.task" rows="4"/></label>
              <template v-if="agent(d)">
                <Choice :value="d" :fallback="p?.membership.model||p?.model||store.defaults.model" hint="继承" @change="v=>Object.assign(d!,v)"/>
                <small v-if="model" class="break">预计使用 {{modelName(model.model)}} · {{effortName(model.effort)}}，分别来自{{model.modelSource}}与{{model.effortSource}}。</small>
                <label class="field">输入<select v-model="d.input"><option value="both">简报和上游产物</option><option value="previous">仅上游产物</option><option value="brief">仅简报</option></select></label>
                <label class="field">输出要求<input v-model="d.output" placeholder="例如三条可执行建议"/></label>
                <label class="field">正式运行超时（分钟，0 不限）<input type="number" v-model.number="d.timeout" min="0" max="1440"/></label>
                <label class="row small"><input type="checkbox" v-model="d.includeFiles"/>同时引用上游资料</label>
                <small v-if="d.includeFiles" class="break">将接收输入范围内的上游文件引用。未命中分支的文件将跳过。</small>
                <small v-for="file in inputFiles.filter(item=>!d?.files.some(f=>f.id===item.id))" :key="file.id" class="break">上游 · {{file.path}}</small>
              </template>
              <template v-if="agent(d)||d.kind==='start'">
                <div class="row"><button class="link" @click="attempt(()=>attach())"><Paperclip :size="15"/>添加文件</button><button class="link" @click="attempt(()=>attach(true))">引用目录</button></div>
                <select v-if="shared.length" aria-label="引用本会话文件" @change="reuse"><option value="">引用本会话文件…</option><option v-for="file in shared" :key="file.id" :value="file.id" :title="file.path">{{file.name}}</option></select>
                <div class="row small" v-for="(file,i) in d.files" :key="file.id"><span :title="file.path" class="trim grow">{{file.name}}</span><button class="icon tiny" @click="d.files.splice(i,1)"><X/></button></div>
              </template>
              <template v-if="agent(d)">
                <label class="row small"><input type="checkbox" v-model="d.write"/>正式执行前申请单次写入</label>
                <small class="break">{{d.write?'待授权目录':'仅供读取'}} · {{p?.membership.cwd||store.room.workspace||'未指定工作区'}}</small>
              </template>
              <template v-if="d.kind==='review'">
                <label class="field">退回节点<select v-model="d.returnTo"><option value="">不自动返工</option><option v-for="n in ancestors" :key="n.id" :value="n.id">{{n.data.title}}</option></select></label>
                <label class="field">最多返工次数<input type="number" v-model.number="d.limit" min="0" max="8"/></label>
                <label class="row small"><input type="checkbox" v-model="d.mockReject"/>模拟时退回一次</label>
              </template>
              <label v-if="d.kind==='condition'" class="field">上游结果包含<input v-model="d.keyword" placeholder="关键词"/></label>
              <label v-if="d.kind==='deliver'||d.kind==='end'" class="field">导出文件名<input v-model="d.output" placeholder="默认使用节点名称"/></label>
              <label v-if="d.kind==='deliver'||d.kind==='end'" class="field">交付格式<select :value="d.format||'json'" @change="d.format=($event.target as HTMLSelectElement).value as 'md'|'txt'|'json'"><option value="md">Markdown · .md</option><option value="txt">纯文本 · .txt</option><option value="json">结构化记录 · .json</option></select></label>
            </fieldset>
            <small v-if="d.kind==='start'">从底部圆点拖至下一节点顶部。多条出线可并行执行。简报文件只向已勾选引用上游资料的成员传递。</small>
            <small v-if="d.kind==='merge'">全部上游完成后汇总。未选成员时直接拼接各分支结果。</small>
            <small v-if="d.kind==='review'">超出返工上限后等待人工决定。返工路径中禁止安排写入。</small>
            <small v-if="d.kind==='deliver'">正式运行会等待你选择保存位置，成功交付文件后再继续。模拟不会写入文件。</small>
            <small v-if="d.kind==='end'">可在运行记录中手动导出最终产物。</small>
            <button v-if="result" class="link" @click="tab='runs'">查看节点结果 <ArrowRight :size="14"/></button>
          </template>
          <template v-else-if="edge">
            <h3>连线</h3><p class="break">{{stageOf(edge.source)?.data.title}} → {{stageOf(edge.target)?.data.title}}</p>
            <button v-if="edge.data?.route" :disabled="locked" class="outline" @click="reverseRoute">当前{{edge.label}} · 对调分支</button>
            <button :disabled="locked" class="outline danger" @click="removeSelected">删除连线</button>
          </template>
          <template v-else><h3>画布</h3><p>{{flow.nodes.length}} 个节点 · {{flow.edges.length}} 条连线</p><small>拖入一个节点，从底部圆点连接到下一个节点的顶部。选中节点或连线后可按 Delete 删除。</small></template>
        </template>
        <template v-else-if="trace">
          <label class="field">运行记录<select :value="trace.id" @change="record=($event.target as HTMLSelectElement).value">
            <option v-for="t in flow.records" :key="t.id" :value="t.id">{{t.demo?'模拟':'正式'}} · {{new Date(t.started).toLocaleString()}} · {{stateNames[t.state]}}</option>
          </select></label>
          <small>{{trace.demo?'仅模拟流程，不调用模型，不写入工作区。':'指令保留在任务记录中，成员回复同步进入群聊。'}}</small>
          <template v-if="trace.id===current.id&&pending.length">
            <button v-for="n in pending" class="wf-attention row" :key="n.id" @click="selectNode(n.id)"><CircleAlert :size="15"/>{{n.data.title}} · 需要处理</button>
          </template>
          <template v-if="result&&d">
            <h3 class="break">{{d.title}}</h3>
            <p class="break">{{task&&['queued','running','approval'].includes(task.status)?task.progress:result.note}}</p>
            <small v-if="result.model">{{modelName(result.model)}} · {{effortName(result.effort||'')}}</small>
            <small v-if="task?.modelSource">模型来自{{task.modelSource}}，思考强度来自{{task.effortSource}}。</small>
            <small v-if="task&&!trace.demo">服务回执 · {{task.actualModel||'模型待确认'}} · {{task.actualEffort?effortName(task.actualEffort):'强度待确认'}}</small>
            <small v-if="task?.forkLastTurnId" class="break">分叉点 {{task.forkLastTurnId}}</small>
            <button v-if="task?.approval" class="primary" @click="dialog('approval',task.id)">处理 Codex 审批</button>
            <div v-if="result.text" class="wf-output break">{{result.text}}</div>
            <div v-if="result.messageId||result.text" class="row spread">
              <button v-if="result.messageId" class="link" @click="jump(result.messageId,trace.roomId)"><MessagesSquare :size="14"/>定位消息</button>
              <button v-if="result.text&&result.gate!=='deliver'" class="link" :disabled="exporting" @click="attempt(download)"><Download :size="14"/>导出产物</button>
            </div>
            <template v-if="trace.id===current.id&&!live(trace)">
              <template v-if="result.status==='approval'">
                <div v-if="result.gate==='write'" class="wf-warning break"><strong>{{p?.name}} · {{p?.membership.cwd||store.room.workspace}}</strong><p v-if="model">{{modelName(model.model)}} · {{effortName(model.effort)}}</p><p>{{d.task}}</p><p v-for="file in inputFiles" :key="file.id">{{file.path}}</p></div>
                <textarea v-if="result.gate==='review'" v-model="feedback" placeholder="退回理由（可选）"/>
                <div class="row">
                  <button v-if="result.gate==='deliver'" class="primary" :disabled="exporting" @click="attempt(download)"><Download :size="14"/>保存并继续</button>
                  <button v-else class="primary" @click="decide('accept')"><Check :size="14"/>{{result.gate==='write'?'授权本次写入':'确认通过'}}</button>
                  <button v-if="result.gate==='review'&&d.returnTo" class="outline" @click="decide('return')">退回</button>
                  <button class="link danger" @click="stop(trace)">拒绝并停止</button>
                </div>
              </template>
              <button v-if="result.status==='error'" class="outline" @click="decide('retry')">重试失败节点</button>
              <template v-if="result.status==='uncertain'"><textarea v-model="feedback" placeholder="核对实际文件后填写已完成结果"/><button class="outline" :disabled="!feedback.trim()" @click="decide('confirmed')">确认已完成，不再执行</button></template>
            </template>
          </template>
          <div class="wf-rule"></div>
          <h3 class="row"><FileCheck2 :size="16"/>运行过程</h3>
          <details v-for="(entry,i) in [...trace.history].reverse()" :key="trace.id+i" class="wf-log">
            <summary>{{entry.title}} <time>{{clock(entry.time)}}</time><small>{{entry.note}}</small></summary>
            <div v-if="entry.text" class="wf-output break">{{entry.text}}</div>
            <button v-if="entry.messageId" class="link" @click="jump(entry.messageId,trace.roomId)">定位消息</button>
          </details>
        </template>
        <small v-else>还没有记录。点击「模拟运行」可在本地检查整个流程。</small>
      </div>
    </aside>
  </div>
</div>
</template>
